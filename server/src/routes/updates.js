const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');

// Güncellemelerin bulunduğu klasör
const UPDATES_DIR = path.join(__dirname, '../../updates');

// Güncelleme bilgilerini içeren dosya
const UPDATE_INFO_FILE = path.join(UPDATES_DIR, 'latest.yml');

// latest.yml dosyasını servis et (electron-updater için gerekli)
router.get('/latest.yml', (req, res) => {
    if (fs.existsSync(UPDATE_INFO_FILE)) {
        res.sendFile(UPDATE_INFO_FILE);
    } else {
        res.status(404).json({
            success: false,
            message: 'Güncelleme bilgisi bulunamadı'
        });
    }
});

// Windows için latest.yml
router.get('/latest-win.yml', (req, res) => {
    const winFile = path.join(UPDATES_DIR, 'latest-win.yml');
    if (fs.existsSync(winFile)) {
        res.sendFile(winFile);
    } else if (fs.existsSync(UPDATE_INFO_FILE)) {
        res.sendFile(UPDATE_INFO_FILE);
    } else {
        res.status(404).json({
            success: false,
            message: 'Güncelleme bilgisi bulunamadı'
        });
    }
});

// Mac için latest.yml
router.get('/latest-mac.yml', (req, res) => {
    const macFile = path.join(UPDATES_DIR, 'latest-mac.yml');
    if (fs.existsSync(macFile)) {
        res.sendFile(macFile);
    } else {
        res.status(404).json({
            success: false,
            message: 'Güncelleme bilgisi bulunamadı'
        });
    }
});

// Linux için latest.yml
router.get('/latest-linux.yml', (req, res) => {
    const linuxFile = path.join(UPDATES_DIR, 'latest-linux.yml');
    if (fs.existsSync(linuxFile)) {
        res.sendFile(linuxFile);
    } else {
        res.status(404).json({
            success: false,
            message: 'Güncelleme bilgisi bulunamadı'
        });
    }
});

// Güncelleme dosyasını indir
router.get('/:filename', (req, res) => {
    const { filename } = req.params;
    const filePath = path.join(UPDATES_DIR, filename);
    
    // Güvenlik kontrolü - path traversal engelle
    if (!filePath.startsWith(UPDATES_DIR)) {
        return res.status(403).json({
            success: false,
            message: 'Erişim reddedildi'
        });
    }
    
    if (fs.existsSync(filePath)) {
        res.download(filePath);
    } else {
        res.status(404).json({
            success: false,
            message: 'Dosya bulunamadı'
        });
    }
});

// API: Mevcut sürüm bilgisi
router.get('/api/version', (req, res) => {
    try {
        if (fs.existsSync(UPDATE_INFO_FILE)) {
            const content = fs.readFileSync(UPDATE_INFO_FILE, 'utf8');
            const versionMatch = content.match(/version:\s*(.+)/);
            const version = versionMatch ? versionMatch[1].trim() : 'unknown';
            
            res.json({
                success: true,
                data: {
                    version,
                    releaseDate: new Date().toISOString()
                }
            });
        } else {
            res.json({
                success: true,
                data: {
                    version: '0.1.0-alpha',
                    releaseDate: new Date().toISOString()
                }
            });
        }
    } catch (error) {
        console.error('Version info error:', error);
        res.status(500).json({
            success: false,
            message: 'Sürüm bilgisi alınamadı'
        });
    }
});

module.exports = router;
