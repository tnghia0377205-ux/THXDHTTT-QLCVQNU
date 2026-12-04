import React, { useState } from 'react';
import { X, Sparkles, Search, FileText } from 'lucide-react';
import { apiFetch } from '../api/client';
import { DocStatusBadge, UrgencyBadge } from './StatusBadge';

export default function AiAssistantModal({ open, onClose, onSelectDoc }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState('');
  const [results, setResults] = useState([]);
  const [err, setErr] = useState('');

  if (!open) return null;

  async function handleAsk(e) {
    e.preventDefault();
    if (!question.trim()) return;
    setLoading(true);
    setErr('');
    try {
      const res = await apiFetch('/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({ question }),
      });
      setAnswer(res.answer);
      setResults(res.results || []);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Trợ lý tra cứu Công văn số QNU</h3>
              <p className="text-xs text-slate-500">
                Tìm kiếm bằng ngôn ngữ tự nhiên · Tuân thủ tuyệt đối phân quyền & bảo mật nội bộ
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <form onSubmit={handleAsk} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="VD: Tìm văn bản đến khẩn về chuyển đổi số..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? 'Đang tra cứu...' : 'Hỏi trợ lý'}
            </button>
          </form>

          {err && <div className="p-3 rounded-lg bg-rose-50 text-xs text-rose-700">{err}</div>}
          {answer && <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-xs text-blue-900">{answer}</div>}

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {results.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Nhập câu hỏi tra cứu để bắt đầu. Văn bản Mật/Tối mật không bao giờ bị gửi ra ngoài hệ thống QNU.
              </div>
            ) : (
              results.map((doc) => (
                <button
                  key={doc.DocumentId}
                  onClick={() => {
                    onSelectDoc(doc.DocumentId);
                    onClose();
                  }}
                  className="w-full text-left p-3.5 hover:bg-slate-50 flex items-start justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                      <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>{doc.DocumentNumber || doc.IncomingNumber || `#${doc.DocumentId}`}</span>
                      <span className="text-slate-400">·</span>
                      <span className="truncate">{doc.Title}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <UrgencyBadge urgency={doc.Urgency} />
                    <DocStatusBadge status={doc.Status} />
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
