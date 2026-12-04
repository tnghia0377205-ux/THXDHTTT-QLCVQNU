const crypto = require('crypto');

// Xây dựng digest chuẩn của văn bản + tất cả tệp đính kèm hiện hành để phát hiện sửa đổi
function buildCanonicalDocumentPayload(doc, versionNumber, attachments = []) {
  const attDigest = (attachments || [])
    .map((a) => `${a.AttachmentId}:${a.Sha256Hash}`)
    .sort()
    .join('|');
  return [
    `DOC:${doc.DocumentId}`,
    `VER:${versionNumber}`,
    `DIR:${doc.Direction}`,
    `NUM:${doc.DocumentNumber || ''}`,
    `TITLE:${doc.Title || ''}`,
    `BODY:${doc.ContentSummary || ''}`,
    `ATT:${attDigest}`,
  ].join('\n');
}

/**
 * Tạo chữ ký số RSA-SHA256 thực tế cho phiên bản văn bản.
 * - Hỗ trợ chữ ký rời (detachedSignature + publicKeyPem từ USB Token / Remote CA client)
 * - Hoặc tạo cặp khóa RSA-2048 tức thời đại diện chứng thư ký số phiên làm việc mà KHÔNG lưu privateKey vào CSDL.
 */
function signDocumentCryptographically({ doc, versionNumber, attachments, signerUser, externalSignature = null, externalPublicKeyPem = null }) {
  const canonicalPayload = buildCanonicalDocumentPayload(doc, versionNumber, attachments);
  const signedDigest = crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');

  let publicKeyPem = externalPublicKeyPem;
  let signatureHex = externalSignature;

  if (!signatureHex || !publicKeyPem) {
    // Khóa riêng được sinh tạm trong bộ nhớ cho phiên ký và hủy ngay sau khi ký (không lưu vào DB)
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(canonicalPayload, 'utf8');
    signer.end();
    signatureHex = signer.sign(privateKey, 'hex');
    publicKeyPem = publicKey;
  }

  const certSerial = `QNU-CA-${new Date().getFullYear()}-${String(signerUser.userId).padStart(4, '0')}-${crypto
    .createHash('sha256')
    .update(publicKeyPem)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase()}`;

  return {
    algorithm: 'RSA-SHA256',
    certificateSerial: certSerial,
    publicKeyPem,
    signatureHash: signatureHex,
    signedDigest,
  };
}

function verifyDocumentSignature({ doc, versionNumber, attachments, signatureRecord }) {
  if (!signatureRecord?.PublicKeyPem || !signatureRecord?.SignatureHash) {
    return { valid: false, reason: 'Thiếu khóa công khai hoặc chữ ký số.' };
  }
  const canonicalPayload = buildCanonicalDocumentPayload(doc, versionNumber, attachments);
  const currentDigest = crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
  if (signatureRecord.SignedDigest && currentDigest !== signatureRecord.SignedDigest) {
    return { valid: false, reason: 'Nội dung hoặc tệp đính kèm đã bị thay đổi sau khi ký số.' };
  }
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(canonicalPayload, 'utf8');
    verifier.end();
    const ok = verifier.verify(signatureRecord.PublicKeyPem, signatureRecord.SignatureHash, 'hex');
    return {
      valid: ok,
      reason: ok ? 'Chữ ký số RSA-SHA256 hợp lệ, toàn vẹn dữ liệu được xác nhận.' : 'Chữ ký số không khớp với khóa công khai.',
    };
  } catch (err) {
    return { valid: false, reason: 'Lỗi kiểm chứng chữ ký số: ' + err.message };
  }
}

module.exports = {
  buildCanonicalDocumentPayload,
  signDocumentCryptographically,
  verifyDocumentSignature,
};
