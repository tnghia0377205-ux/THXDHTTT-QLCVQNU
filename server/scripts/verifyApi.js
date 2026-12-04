const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');

const BASE = 'http://localhost:5055/api';

async function req(p, opts = {}) {
  const res = await fetch(`${BASE}${p}`, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function waitForHealth(retries = 25) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await req('/health');
      if (r.status === 200 && r.data.status === 'ok') return r.data;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Server did not become healthy in time');
}

async function main() {
  const serverProc = spawn('node', ['src/index.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: '5055' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProc.stderr.on('data', (d) => process.stderr.write(d));

  try {
    const health = await waitForHealth();
    console.log('1. Health:', health);
    assert.strictEqual(health.db, 'CongVanSoQNU');

    // Login ADMIN
    const adminLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Admin@QNU2026' }),
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminToken = adminLogin.data.accessToken;
    console.log('2. ADMIN login OK');

    // ADMIN can view Audit Logs
    const auditAdmin = await req('/audit-logs', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(auditAdmin.status, 200);
    assert(Array.isArray(auditAdmin.data.logs) && auditAdmin.data.logs.length > 0);
    console.log('3. ADMIN GET /audit-logs OK, count:', auditAdmin.data.logs.length);

    // Login VAN_THU
    const vtLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'vanthu_qnu', password: 'Qnu@2026' }),
    });
    assert.strictEqual(vtLogin.status, 200);
    const vtToken = vtLogin.data.accessToken;

    // VAN_THU MUST be denied Audit Logs (403)
    const auditVt = await req('/audit-logs', {
      headers: { Authorization: `Bearer ${vtToken}` },
    });
    assert.strictEqual(auditVt.status, 403);
    console.log('4. VAN_THU GET /audit-logs blocked with 403 OK');

    // Login CHUYEN_VIEN
    const cvLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'chuyenvien_qnu', password: 'Qnu@2026' }),
    });
    assert.strictEqual(cvLogin.status, 200);
    const cvToken = cvLogin.data.accessToken;

    const auditCv = await req('/audit-logs', {
      headers: { Authorization: `Bearer ${cvToken}` },
    });
    assert.strictEqual(auditCv.status, 403);
    const usersCv = await req('/users', {
      headers: { Authorization: `Bearer ${cvToken}` },
    });
    assert.strictEqual(usersCv.status, 403);
    console.log('5. CHUYEN_VIEN blocked from /audit-logs & /users (403) OK');

    // Test Dashboard, Documents, Tasks, Departments, Archive, AI
    const [dash, docs, tasks, depts, arch, ai] = await Promise.all([
      req('/dashboard', { headers: { Authorization: `Bearer ${vtToken}` } }),
      req('/documents', { headers: { Authorization: `Bearer ${vtToken}` } }),
      req('/tasks', { headers: { Authorization: `Bearer ${cvToken}` } }),
      req('/departments', { headers: { Authorization: `Bearer ${vtToken}` } }),
      req('/archive', { headers: { Authorization: `Bearer ${vtToken}` } }),
      req('/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vtToken}` },
        body: JSON.stringify({ title: 'Kế hoạch chuyển đổi số CNTT năm 2026', content: 'Triển khai tại QNU.' }),
      }),
    ]);
    assert.strictEqual(dash.status, 200);
    assert.strictEqual(docs.status, 200);
    assert.strictEqual(tasks.status, 200);
    assert.strictEqual(depts.status, 200);
    assert.strictEqual(arch.status, 200);
    assert.strictEqual(ai.status, 200);
    console.log('6. Dashboard, Documents, Tasks, Departments, Archive, AI endpoints OK');

    // Verify State Machine prevents skipping steps (create draft -> try jumping straight to Đã phát hành)
    const draft = await req('/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cvToken}` },
      body: JSON.stringify({
        direction: 'OUTGOING',
        title: 'Kiểm thử quy trình trạng thái Công văn số QNU',
        contentSummary: 'Tài liệu kiểm thử tự động',
        confidentiality: 'THUONG',
        urgency: 'THUONG',
      }),
    });
    assert.strictEqual(draft.status, 201);
    const draftId = draft.data.document.DocumentId;

    const illegalJump = await req(`/documents/${draftId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vtToken}` },
      body: JSON.stringify({ toStatus: 'Đã phát hành' }),
    });
    assert.strictEqual(illegalJump.status, 400);
    console.log('7. State Machine illegal jump blocked (400) OK');

    // Clean up test draft via soft delete
    const del = await req(`/documents/${draftId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(del.status, 200);
    console.log('8. E2E API verification PASSED 100%!');
  } finally {
    serverProc.kill();
  }
}

main().catch((err) => {
  console.error('E2E verification FAILED:', err);
  process.exit(1);
});
