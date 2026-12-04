function errorHandler(err, req, res, _next) {
  console.error(`[${req.requestId || 'ERR'}]`, err);
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'Tệp đính kèm vượt quá dung lượng cho phép.' });
  }
  const status = err.statusCode || 500;
  // Không để lộ stack trace hay thông tin SQL nội bộ ra ngoài
  const message = status < 500 ? err.message : 'Đã xảy ra lỗi xử lý trên máy chủ. Vui lòng thử lại.';
  res.status(status).json({ message, requestId: req.requestId });
}

module.exports = errorHandler;
