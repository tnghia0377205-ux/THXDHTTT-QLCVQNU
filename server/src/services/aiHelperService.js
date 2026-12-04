const db = require('../config/db');

// Trợ lý AI nội bộ bảo toàn quyền riêng tư (không gửi văn bản Mật/Tối mật ra dịch vụ ngoài)
function extractMetadataFromText(text = '') {
  const docNumMatch = text.match(/\b(\d{1,5}\/[A-ZĐÂĂÊÔƠƯ\-]{2,20})\b/i);
  const dateMatch = text.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/);
  const orgPatterns = [
    /(Bộ Giáo dục và Đào tạo|UBND Tỉnh Bình Định|Trường Đại học Quy Nhơn|Sở Thông tin và Truyền thông|Cục Quản lý chất lượng)/i,
  ];
  let issuingOrg = null;
  for (const p of orgPatterns) {
    const m = text.match(p);
    if (m) {
      issuingOrg = m[1];
      break;
    }
  }

  let isoDate = null;
  if (dateMatch) {
    const [, d, m, y] = dateMatch;
    isoDate = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return {
    suggestedDocumentNumber: docNumMatch ? docNumMatch[1].toUpperCase() : null,
    suggestedIssueDate: isoDate,
    suggestedIssuingOrg: issuingOrg,
  };
}

function summarizeTextLocal(title = '', content = '') {
  const clean = `${title}. ${content}`.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Chưa có nội dung để tóm tắt.';
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length <= 2) return clean.slice(0, 320);
  return `${sentences[0]} ${sentences[1]}`.slice(0, 360);
}

function suggestUnitLocal(title = '', content = '') {
  const text = `${title} ${content}`.toLowerCase();
  if (/cntt|công nghệ thông tin|chuyển đổi số|an toàn thông tin|phần mềm|mạng/.test(text)) {
    return { code: 'KCNTT', name: 'Khoa Công nghệ thông tin', reason: 'Liên quan đến CNTT / chuyển đổi số / hạ tầng số.' };
  }
  if (/tuyển sinh|đào tạo|kiểm định|chương trình|sinh viên|học vụ/.test(text)) {
    return { code: 'PDT', name: 'Phòng Đào tạo', reason: 'Liên quan đến đào tạo, tuyển sinh hoặc kiểm định.' };
  }
  if (/hội thảo|nghiên cứu|khoa học|đề tài|hợp tác quốc tế/.test(text)) {
    return { code: 'PKHCN', name: 'Phòng Khoa học Công nghệ & Hợp tác Quốc tế', reason: 'Liên quan đến nghiên cứu khoa học / hội thảo.' };
  }
  return { code: 'PHC_TH', name: 'Phòng Hành chính - Tổng hợp', reason: 'Phù hợp đầu mối tổng hợp hành chính trường.' };
}

async function detectDuplicates(title, documentNumber = null) {
  const tokens = String(title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 5);

  if (documentNumber) {
    const exact = await db.query(
      `SELECT TOP 5 DocumentId, Direction, DocumentNumber, IncomingNumber, Title, Status, Confidentiality
       FROM dbo.Documents WHERE IsDeleted = 0 AND DocumentNumber = @docNum`,
      { docNum: documentNumber }
    );
    if (exact.recordset.length > 0) return exact.recordset;
  }

  if (tokens.length === 0) return [];
  const keyword = `%${tokens[0]}%`;
  const res = await db.query(
    `SELECT TOP 5 DocumentId, Direction, DocumentNumber, IncomingNumber, Title, Status, Confidentiality
     FROM dbo.Documents
     WHERE IsDeleted = 0 AND Title LIKE @kw
     ORDER BY CreatedAt DESC`,
    { kw: keyword }
  );
  return res.recordset;
}

module.exports = {
  extractMetadataFromText,
  summarizeTextLocal,
  suggestUnitLocal,
  detectDuplicates,
};
