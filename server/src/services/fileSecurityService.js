const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.png',
  '.jpg',
  '.jpeg',
]);

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png',
  'image/jpeg',
]);

function scanFileBuffer(buffer, ext) {
  if (!buffer || buffer.length === 0) {
    return { safe: false, reason: 'Tệp rỗng không hợp lệ.' };
  }
  // Reject Windows PE executable (MZ) or ELF binary disguised as document
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    return { safe: false, reason: 'Phát hiện tệp thực thi (MZ/EXE) bị chặn bởi chính sách quét mã độc.' };
  }
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return { safe: false, reason: 'Phát hiện tệp nhị phân ELF bị chặn.' };
  }
  // Check PDF header for .pdf
  if (ext === '.pdf' && buffer.slice(0, 4).toString('ascii') !== '%PDF') {
    return { safe: false, reason: 'Định dạng nội dung tệp không khớp chữ ký %PDF.' };
  }
  // Basic script injection scan in text-like headers
  const headText = buffer.slice(0, Math.min(buffer.length, 4096)).toString('utf8').toLowerCase();
  if (headText.includes('<script') || headText.includes('<?php') || headText.includes('powershell -enc')) {
    return { safe: false, reason: 'Phát hiện mã kịch bản đáng ngờ trong tệp tải lên.' };
  }

  return { safe: true };
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function getStorageDir() {
  const dir = process.env.STORAGE_DIR
    ? path.resolve(process.env.STORAGE_DIR)
    : path.join(__dirname, '..', '..', 'storage', 'attachments');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

module.exports = {
  ALLOWED_EXTENSIONS,
  ALLOWED_MIMES,
  scanFileBuffer,
  sha256File,
  getStorageDir,
};
