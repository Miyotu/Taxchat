const fs = require('fs');
const path = require('path');
const { Op, fn, col } = require('sequelize');
const { Badge, UserBadge, User } = require('../models');
const { logAuditFromRequest } = require('../utils/audit');
const { AUTO_RULES, RARITIES, slugifyBadge, serializeBadge, applyAutoBadge } = require('../utils/badges');

const fail = (res, status, message) => res.status(status).json({ success: false, message });

function removeUpload(fileUrl) {
    const relative = String(fileUrl || '').replace(/^\/+/, '');
    if (!relative.startsWith('media/') && !relative.startsWith('uploads/')) return;
    const disk = path.join(__dirname, '../../uploads', relative.replace(/^uploads\//, ''));
    try { if (fs.existsSync(disk)) fs.unlinkSync(disk); } catch (_error) { /* ignore */ }
}

const IMAGE_TYPES = ['image/png', 'image/webp', 'image/gif', 'image/jpeg'];
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

// Problem with an uploaded badge image, or null. A refused file is removed.
function imageError(file) {
    if (!file) return null;
    const message = !IMAGE_TYPES.includes(file.mimetype) ? 'Rozet resmi PNG, WEBP, GIF veya JPG olmalı'
        : file.size > IMAGE_MAX_BYTES ? 'Rozet resmi en fazla 2 MB olabilir' : null;
    if (message) removeUpload(`/media/${file.filename}`);
    return message;
}

function cleanColor(value) {
    const color = String(value || '').trim();
    return /^#[0-9a-f]{6}$/i.test(color) ? color : null;
}

function readPayload(body = {}, file = null, current = null) {
    const name = String(body.name ?? current?.name ?? '').trim().slice(0, 80);
    const autoRule = AUTO_RULES.includes(body.autoRule) ? body.autoRule : (current?.auto_rule || 'none');
    let autoUntil = current?.auto_until || null;
    if (body.autoUntil !== undefined) {
        const date = body.autoUntil ? new Date(body.autoUntil) : null;
        autoUntil = date && !Number.isNaN(date.getTime()) ? date : null;
    }
    const removeIcon = String(body.removeIcon) === 'true';
    return {
        name,
        slug: slugifyBadge(body.slug || current?.slug || name),
        description: String(body.description ?? current?.description ?? '').trim().slice(0, 255) || null,
        rarity: RARITIES.some((rarity) => rarity.key === body.rarity) ? body.rarity : (current?.rarity || 'common'),
        color: body.color !== undefined ? cleanColor(body.color) : (current?.color || null),
        auto_rule: autoRule,
        auto_until: autoRule === 'register_before' ? autoUntil : null,
        position: Number.isFinite(Number(body.position)) ? Math.round(Number(body.position)) : (current?.position || 0),
        is_active: body.isActive !== undefined ? String(body.isActive) !== 'false' : (current ? current.is_active : true),
        icon_url: file ? `/media/${file.filename}` : (removeIcon ? null : (current?.icon_url || null))
    };
}

async function holderCounts() {
    const rows = await UserBadge.findAll({
        attributes: ['badge_id', [fn('COUNT', col('id')), 'count']],
        group: ['badge_id'],
        raw: true
    });
    return new Map(rows.map((row) => [Number(row.badge_id), Number(row.count || 0)]));
}

exports.listBadges = async (req, res) => {
    try {
        const [badges, counts] = await Promise.all([
            Badge.findAll({ order: [['position', 'ASC'], ['id', 'ASC']] }),
            holderCounts()
        ]);
        res.json({ success: true, data: badges.map((badge) => serializeBadge(badge, { holderCount: counts.get(badge.id) || 0 })), rarities: RARITIES });
    } catch (error) {
        console.error('List badges error:', error);
        fail(res, 500, 'Rozetler yüklenemedi');
    }
};

exports.createBadge = async (req, res) => {
    try {
        const problem = imageError(req.file);
        if (problem) return fail(res, 400, problem);
        const payload = readPayload(req.body, req.file);
        if (!payload.name) return fail(res, 400, 'Rozet adı gerekli');
        if (!payload.slug) return fail(res, 400, 'Geçerli bir rozet adı girin');
        if (await Badge.findOne({ where: { slug: payload.slug } })) return fail(res, 409, 'Bu isimde bir rozet zaten var');
        const badge = await Badge.create({ ...payload, created_by: req.userId });
        const autoGranted = await applyAutoBadge(badge);
        await logAuditFromRequest(req, 'admin.badge_create', { targetType: 'badge', targetId: badge.id, metadata: { slug: badge.slug, autoRule: badge.auto_rule, autoGranted } });
        res.json({ success: true, message: autoGranted ? `Rozet oluşturuldu, ${autoGranted} kullanıcıya verildi` : 'Rozet oluşturuldu', data: serializeBadge(badge, { holderCount: autoGranted }) });
    } catch (error) {
        console.error('Create badge error:', error);
        fail(res, 500, 'Rozet oluşturulamadı');
    }
};

exports.updateBadge = async (req, res) => {
    try {
        const badge = await Badge.findByPk(Number(req.params.badgeId));
        if (!badge) return fail(res, 404, 'Rozet bulunamadı');
        const problem = imageError(req.file);
        if (problem) return fail(res, 400, problem);
        const payload = readPayload(req.body, req.file, badge);
        if (!payload.name) return fail(res, 400, 'Rozet adı gerekli');
        const duplicate = await Badge.findOne({ where: { slug: payload.slug, id: { [Op.ne]: badge.id } } });
        if (duplicate) return fail(res, 409, 'Bu isimde bir rozet zaten var');
        if (badge.icon_url && badge.icon_url !== payload.icon_url) removeUpload(badge.icon_url);
        await badge.update(payload);
        const autoGranted = await applyAutoBadge(badge);
        await logAuditFromRequest(req, 'admin.badge_update', { targetType: 'badge', targetId: badge.id, metadata: { slug: badge.slug, autoGranted } });
        const counts = await holderCounts();
        res.json({ success: true, message: autoGranted ? `Rozet güncellendi, ${autoGranted} kullanıcıya daha verildi` : 'Rozet güncellendi', data: serializeBadge(badge, { holderCount: counts.get(badge.id) || 0 }) });
    } catch (error) {
        console.error('Update badge error:', error);
        fail(res, 500, 'Rozet güncellenemedi');
    }
};

exports.deleteBadge = async (req, res) => {
    try {
        const badge = await Badge.findByPk(Number(req.params.badgeId));
        if (!badge) return fail(res, 404, 'Rozet bulunamadı');
        await UserBadge.destroy({ where: { badge_id: badge.id } });
        removeUpload(badge.icon_url);
        await badge.destroy();
        await logAuditFromRequest(req, 'admin.badge_delete', { targetType: 'badge', targetId: badge.id, metadata: { slug: badge.slug } });
        res.json({ success: true, message: 'Rozet silindi' });
    } catch (error) {
        console.error('Delete badge error:', error);
        fail(res, 500, 'Rozet silinemedi');
    }
};

exports.listBadgeHolders = async (req, res) => {
    try {
        const badgeId = Number(req.params.badgeId);
        const q = String(req.query.q || '').trim();
        const rows = await UserBadge.findAll({
            where: { badge_id: badgeId },
            order: [['granted_at', 'DESC']],
            limit: 200,
            raw: true
        });
        const userWhere = { id: rows.map((row) => row.user_id) };
        if (q) userWhere[Op.or] = [{ username: { [Op.like]: `%${q}%` } }, { display_name: { [Op.like]: `%${q}%` } }];
        const users = await User.findAll({ where: userWhere, attributes: ['id', 'username', 'display_name', 'avatar_url'] });
        const byId = new Map(users.map((user) => [user.id, user]));
        const total = await UserBadge.count({ where: { badge_id: badgeId } });
        res.json({
            success: true,
            data: {
                total,
                users: rows.filter((row) => byId.has(row.user_id)).map((row) => {
                    const user = byId.get(row.user_id);
                    return { id: user.id, username: user.username, displayName: user.display_name, avatarUrl: user.avatar_url, grantedAt: row.granted_at, grantedBy: row.granted_by };
                })
            }
        });
    } catch (error) {
        console.error('List badge holders error:', error);
        fail(res, 500, 'Rozet sahipleri yüklenemedi');
    }
};

// Grant to one or more usernames: "ahmet, ayse @mehmet"
exports.grantBadge = async (req, res) => {
    try {
        const badge = await Badge.findByPk(Number(req.params.badgeId));
        if (!badge) return fail(res, 404, 'Rozet bulunamadı');
        const names = [...new Set(String(req.body.usernames || req.body.username || '')
            .split(/[\s,;]+/).map((name) => name.replace(/^@/, '').trim()).filter(Boolean))].slice(0, 100);
        const ids = (Array.isArray(req.body.userIds) ? req.body.userIds : []).map(Number).filter((id) => id > 0);
        if (!names.length && !ids.length) return fail(res, 400, 'En az bir kullanıcı adı girin');
        const users = await User.findAll({
            where: { [Op.or]: [names.length ? { username: names } : null, ids.length ? { id: ids } : null].filter(Boolean) },
            attributes: ['id', 'username']
        });
        const found = new Set(users.map((user) => user.username.toLowerCase()));
        const missing = names.filter((name) => !found.has(name.toLowerCase()));
        if (!users.length) return fail(res, 404, 'Kullanıcı bulunamadı');
        const existing = new Set((await UserBadge.findAll({ where: { badge_id: badge.id, user_id: users.map((u) => u.id) }, attributes: ['user_id'], raw: true })).map((row) => Number(row.user_id)));
        const fresh = users.filter((user) => !existing.has(user.id));
        if (fresh.length) {
            await UserBadge.bulkCreate(fresh.map((user) => ({ user_id: user.id, badge_id: badge.id, granted_by: req.userId, granted_at: new Date() })), { ignoreDuplicates: true });
        }
        await logAuditFromRequest(req, 'admin.badge_grant', { targetType: 'badge', targetId: badge.id, metadata: { users: fresh.map((u) => u.username) } });
        const parts = [`${fresh.length} kullanıcıya verildi`];
        if (existing.size) parts.push(`${existing.size} kullanıcıda zaten vardı`);
        if (missing.length) parts.push(`bulunamadı: ${missing.join(', ')}`);
        res.json({ success: true, message: parts.join(' • '), data: { granted: fresh.length, alreadyHad: existing.size, missing } });
    } catch (error) {
        console.error('Grant badge error:', error);
        fail(res, 500, 'Rozet verilemedi');
    }
};

exports.revokeBadge = async (req, res) => {
    try {
        const badgeId = Number(req.params.badgeId);
        const userId = Number(req.params.userId);
        const removed = await UserBadge.destroy({ where: { badge_id: badgeId, user_id: userId } });
        if (!removed) return fail(res, 404, 'Kullanıcıda bu rozet yok');
        await logAuditFromRequest(req, 'admin.badge_revoke', { targetType: 'badge', targetId: badgeId, metadata: { userId } });
        res.json({ success: true, message: 'Rozet geri alındı' });
    } catch (error) {
        console.error('Revoke badge error:', error);
        fail(res, 500, 'Rozet geri alınamadı');
    }
};
