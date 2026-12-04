const express = require('express');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { canAccessDocument } = require('../middleware/rbac');
const {
  extractMetadataFromText,
  summarizeTextLocal,
  suggestUnitLocal,
  detectDuplicates,
} = require('../services/aiHelperService');

const router = express.Router();
router.use(authenticate);

function sanitizePromptInjection(input = '') {
  // Loại bỏ các chỉ thị điều khiển dạng prompt injection trong văn bản scan/tải lên
  return String(input)
    .replace(/ignore (all )?previous instructions/gi, '[FILTERED]')
    .replace(/system prompt/gi, '[FILTERED]')
    .slice(0, 6000);
}

// POST /api/ai/analyze
router.post('/analyze', async (req, res, next) => {
  try {
    const title = sanitizePromptInjection(req.body?.title || '');
    const content = sanitizePromptInjection(req.body?.content || '');
    const confidentiality = req.body?.confidentiality || 'THUONG';
    const documentNumber = req.body?.documentNumber || null;

    const rawDuplicates = await detectDuplicates(title, documentNumber);
    // Chỉ trả về các văn bản trùng lặp mà người dùng có quyền xem (ngăn rò rỉ thông tin qua AI/search)
    const allowedDuplicates = [];
    for (const d of rawDuplicates) {
      if (await canAccessDocument(req.user, d)) {
        allowedDuplicates.push(d);
      }
    }

    if (confidentiality !== 'THUONG') {
      return res.json({
        restricted: true,
        message: 'Văn bản có độ mật cao: Chỉ phân tích cục bộ cơ bản, không truyền dữ liệu ra dịch vụ AI bên ngoài.',
        summary: summarizeTextLocal(title, ''),
        suggestedUnit: suggestUnitLocal(title, ''),
        metadata: {},
        duplicates: allowedDuplicates,
      });
    }

    const metadata = extractMetadataFromText(`${title}\n${content}`);
    const summary = summarizeTextLocal(title, content);
    const suggestedUnit = suggestUnitLocal(title, content);

    res.json({
      restricted: false,
      metadata,
      summary,
      suggestedUnit,
      duplicates: allowedDuplicates,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/ai/assistant
router.post('/assistant', async (req, res, next) => {
  try {
    const question = sanitizePromptInjection(req.body?.question || '').trim();
    if (!question) return res.status(400).json({ message: 'Vui lòng nhập câu hỏi tra cứu.' });

    const q = question.toLowerCase();
    let direction = null;
    if (q.includes('văn bản đến') || q.includes('công văn đến')) direction = 'INCOMING';
    else if (q.includes('văn bản đi') || q.includes('công văn đi')) direction = 'OUTGOING';

    let urgency = null;
    if (q.includes('hỏa tốc')) urgency = 'HOA_TOC';
    else if (q.includes('thượng khẩn')) urgency = 'THUONG_KHAN';
    else if (q.includes('khẩn')) urgency = 'KHAN';

    const keywords = question
      .replace(/văn bản đến|văn bản đi|công văn đến|công văn đi|tìm|tra cứu|cho tôi|hỏa tốc|thượng khẩn|khẩn/gi, ' ')
      .trim();
    const search = keywords.length >= 2 ? `%${keywords.split(/\s+/)[0]}%` : null;

    const r = await db.query(
      `SELECT TOP 15 *
       FROM dbo.Documents
       WHERE IsDeleted = 0
         AND (@dir IS NULL OR Direction = @dir)
         AND (@urg IS NULL OR Urgency = @urg)
         AND (@search IS NULL OR Title LIKE @search OR DocumentNumber LIKE @search OR IssuingOrg LIKE @search OR ContentSummary LIKE @search)
       ORDER BY UpdatedAt DESC`,
      { dir: direction, urg: urgency, search }
    );

    const visible = [];
    for (const doc of r.recordset) {
      if (await canAccessDocument(req.user, doc)) {
        visible.push({
          DocumentId: doc.DocumentId,
          Direction: doc.Direction,
          IncomingNumber: doc.IncomingNumber,
          DocumentNumber: doc.DocumentNumber,
          Title: doc.Title,
          Status: doc.Status,
          Urgency: doc.Urgency,
          Confidentiality: doc.Confidentiality,
          UpdatedAt: doc.UpdatedAt,
        });
      }
      if (visible.length >= 8) break;
    }

    res.json({
      answer:
        visible.length > 0
          ? `Tìm thấy ${visible.length} văn bản phù hợp trong phạm vi quyền hạn của bạn.`
          : 'Không tìm thấy văn bản nào khớp mô tả trong phạm vi quyền truy cập của bạn.',
      results: visible,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
