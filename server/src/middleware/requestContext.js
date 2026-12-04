const { v4: uuidv4 } = require('uuid');

function requestContext(req, res, next) {
  req.requestId = uuidv4();
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
    ? forwarded.split(',')[0].trim()
    : req.socket?.remoteAddress || req.ip || '127.0.0.1';
  req.clientIp = rawIp.replace(/^::ffff:/, '');
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

module.exports = requestContext;
