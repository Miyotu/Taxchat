const escapeLike = (value) => {
    if (value === null || value === undefined) return value;
    return String(value).replace(/[\\%_]/g, '\\$&');
};

module.exports = { escapeLike };
