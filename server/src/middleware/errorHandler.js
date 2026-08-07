// 404 Not Found handler
exports.notFoundHandler = (req, res, next) => {
    res.status(404).json({
        success: false,
        message: 'İstenen kaynak bulunamadı',
        path: req.path
    });
};

const { redact } = require('../utils/redact');

// Error handler
exports.errorHandler = (err, req, res, next) => {
    const safeError = redact(err?.message || err);
    console.error('Error:', safeError);
    if (process.env.LOG_REQUEST_ON_ERROR === 'true') {
        const context = redact({
            method: req.method,
            path: req.path,
            query: req.query,
            body: req.body
        });
        console.error('Request context:', context);
    }

    // Multer errors
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
            success: false,
            message: 'Dosya boyutu çok büyük'
        });
    }

    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({
            success: false,
            message: 'Beklenmeyen dosya alanı'
        });
    }

    // Sequelize errors
    if (err.name === 'SequelizeValidationError') {
        return res.status(400).json({
            success: false,
            message: 'Doğrulama hatası',
            errors: err.errors.map(e => ({
                field: e.path,
                message: e.message
            }))
        });
    }

    if (err.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({
            success: false,
            message: 'Bu kayıt zaten mevcut'
        });
    }

    if (err.name === 'SequelizeForeignKeyConstraintError') {
        return res.status(400).json({
            success: false,
            message: 'İlişkili kayıt bulunamadı'
        });
    }

    // Default error
    const statusCode = err.statusCode || 500;
    const message = process.env.NODE_ENV === 'production' 
        ? 'Sunucu hatası oluştu' 
        : err.message;

    res.status(statusCode).json({
        success: false,
        message,
        ...(process.env.NODE_ENV !== 'production' && { stack: err.stack })
    });
};
