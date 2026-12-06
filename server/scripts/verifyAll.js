const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');

const BASE = 'http://localhost:5056/api';

async function req(p, opts = {}) {
  const res = await fetch(`${BASE}${p}`, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function waitForHealth(retries = 30) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await req('/health');
      if (r.status === 200 && r.data.status === 'ok') return r.data;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Server did not become healthy in time');
}

async function login(username, password) {
  const r = await req('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.strictEqual(r.status, 200, `Login failed for ${username}: ${JSON.stringify(r.data)}`);
  return r.data.accessToken;
}

async function main() {
  const serverProc = spawn('node', ['src/index.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: '5056' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProc.stderr.on('data', (d) => process.stderr.write(d));

  try {
    const health = await waitForHealth();
    const spaRes = await fetch('http://localhost:5056/');
    assert.strictEqual(spaRes.status, 200);
    const spaHtml = await spaRes.text();
    assert(spaHtml.includes('<!doctype html>') || spaHtml.includes('<html'), 'Unified Express SPA serving failed');
    const api404 = await req('/nonexistent-endpoint-check');
    assert.strictEqual(api404.status, 404);
    console.log('1. Health + Unified SPA + API 404 OK:', health.db);

    const [adminTok, vtTok, ldTok, cvTok, mustChangeTok] = await Promise.all([
      login('admin', 'Admin@QNU2026'),
      login('vanthu_qnu', 'Qnu@2026'),
      login('lanhdao_qnu', 'Qnu@2026'),
      login('chuyenvien_qnu', 'Qnu@2026'),
      login('qnu-cv002', 'Qnu@2026'),
    ]);
    console.log('2. All 4 roles + pending-password-change user logged in OK');

    // Mandatory first-login password change blocked at Backend
    const blockedMc = await req('/documents', { headers: { Authorization: `Bearer ${mustChangeTok}` } });
    assert.strictEqual(blockedMc.status, 403, `Expected 403, got ${blockedMc.status}: ${JSON.stringify(blockedMc.data)}`);
    assert.strictEqual(blockedMc.data.code, 'MUST_CHANGE_PASSWORD');
    console.log('3. Backend MUST_CHANGE_PASSWORD enforcement OK (403)');

    // Audit Log strictly ADMIN only
    const auditAd = await req('/audit-logs', { headers: { Authorization: `Bearer ${adminTok}` } });
    assert.strictEqual(auditAd.status, 200);
    for (const [role, tok] of [
      ['VAN_THU', vtTok],
      ['LANH_DAO', ldTok],
      ['CHUYEN_VIEN', cvTok],
    ]) {
      const r = await req('/audit-logs', { headers: { Authorization: `Bearer ${tok}` } });
      assert.strictEqual(r.status, 403, `${role} should be blocked from /audit-logs`);
    }
    console.log('4. Audit Logs strictly ADMIN-only verified across all 4 roles');

    // Verify Admin Health, Configs, StaffRegistry
    const [sysHealth, sysCfg, staffReg, chain] = await Promise.all([
      req('/admin/system-health', { headers: { Authorization: `Bearer ${adminTok}` } }),
      req('/admin/configs', { headers: { Authorization: `Bearer ${adminTok}` } }),
      req('/users/staff-registry', { headers: { Authorization: `Bearer ${adminTok}` } }),
      req('/audit-logs/verify-chain', { headers: { Authorization: `Bearer ${adminTok}` } }),
    ]);
    assert.strictEqual(sysHealth.status, 200);
    assert.strictEqual(sysCfg.status, 200);
    assert.strictEqual(staffReg.status, 200);
    assert.strictEqual(chain.status, 200);
    assert.strictEqual(chain.data.valid, true);
    console.log('5. Admin SystemHealth, Configs, StaffRegistry & AuditLog SHA-256 chain OK');

    // ABAC check: CHUYEN_VIEN cannot read MAT document (#2 seeded as MAT)
    const docsVt = await req('/documents?confidentiality=MAT', { headers: { Authorization: `Bearer ${vtTok}` } });
    if (docsVt.data.documents?.length > 0) {
      const matId = docsVt.data.documents[0].DocumentId;
      const cvMat = await req(`/documents/${matId}`, { headers: { Authorization: `Bearer ${cvTok}` } });
      assert.strictEqual(cvMat.status, 403, 'CHUYEN_VIEN must be denied MAT doc');
      console.log(`6. ABAC confidentiality block OK (CHUYEN_VIEN denied MAT doc #${matId})`);
    }

    // Separation of duties: ADMIN & CHUYEN_VIEN cannot register INCOMING doc
    const admIn = await req('/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ direction: 'INCOMING', title: 'Test unauthorized incoming' }),
    });
    assert.strictEqual(admIn.status, 403);

    // Full Outgoing Lifecycle: CHUYEN_VIEN draft -> CHO_PHE_DUYET -> LANH_DAO approve -> DA_KY (RSA-SHA256) -> VAN_THU publish (atomic number)
    const draft = await req('/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cvTok}` },
      body: JSON.stringify({
        direction: 'OUTGOING',
        title: 'Kế hoạch kiểm thử toàn diện hệ thống Công văn số QNU',
        contentSummary: 'Kiểm thử quy trình văn bản đi, chữ ký số RSA-SHA256 và cấp số nguyên tử.',
        confidentiality: 'THUONG',
        urgency: 'KHAN',
      }),
    });
    assert.strictEqual(draft.status, 201);
    const docId = draft.data.document.DocumentId;

    // Submit draft
    const t1 = await req(`/documents/${docId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cvTok}` },
      body: JSON.stringify({ toStatus: 'CHO_PHE_DUYET', note: 'Trình lãnh đạo phê duyệt' }),
    });
    assert.strictEqual(t1.status, 200);

    // Illegal jump straight to DA_PHAT_HANH
    const badJump = await req(`/documents/${docId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vtTok}` },
      body: JSON.stringify({ toStatus: 'DA_PHAT_HANH' }),
    });
    assert.strictEqual(badJump.status, 400);

    // Mandatory reason check on YEU_CAU_CHINH_SUA
    const badReject = await req(`/documents/${docId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ldTok}` },
      body: JSON.stringify({ toStatus: 'YEU_CAU_CHINH_SUA', note: 'no' }),
    });
    assert.strictEqual(badReject.status, 400);

    // ADMIN blocked from approving
    const adminApprove = await req(`/documents/${docId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ toStatus: 'DA_PHE_DUYET', note: 'Admin tries to approve' }),
    });
    assert.strictEqual(adminApprove.status, 400);

    // LANH_DAO approves
    const t2 = await req(`/documents/${docId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ldTok}` },
      body: JSON.stringify({ toStatus: 'DA_PHE_DUYET', note: 'Đồng ý dự thảo' }),
    });
    assert.strictEqual(t2.status, 200);

    // LANH_DAO signs cryptographically (RSA-SHA256)
    const t3 = await req(`/documents/${docId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ldTok}` },
      body: JSON.stringify({ toStatus: 'DA_KY', note: 'Ký số ban hành' }),
    });
    assert.strictEqual(t3.status, 200);

    // Signed document locked from editing
    const editLocked = await req(`/documents/${docId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cvTok}` },
      body: JSON.stringify({ direction: 'OUTGOING', title: 'Sửa trái phép văn bản đã ký' }),
    });
    assert.strictEqual(editLocked.status, 400);

    // Verify RSA-SHA256 digital signature
    const verSig = await req(`/documents/${docId}/verify-signatures`, {
      headers: { Authorization: `Bearer ${ldTok}` },
    });
    assert.strictEqual(verSig.status, 200);
    assert.strictEqual(verSig.data.verifications[0].valid, true);

    // VAN_THU publishes (atomic document number)
    const t4 = await req(`/documents/${docId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vtTok}` },
      body: JSON.stringify({ toStatus: 'DA_PHAT_HANH', note: 'Phát hành điện tử' }),
    });
    assert.strictEqual(t4.status, 200);
    assert(t4.data.documentNumber && t4.data.documentNumber.includes('/QNU-HCTH'));
    console.log('7. Full Outgoing workflow + RSA-SHA256 verification + VersionLock + Atomic numbering OK:', t4.data.documentNumber);

    // Verify Dashboard, Tasks, Archive, AI, Departments CentralHub & FlowSummary
    const [dash, tasks, arch, aiRes, deptsRes, flowIn, flowOut] = await Promise.all([
      req('/dashboard', { headers: { Authorization: `Bearer ${ldTok}` } }),
      req('/tasks', { headers: { Authorization: `Bearer ${cvTok}` } }),
      req('/archive', { headers: { Authorization: `Bearer ${vtTok}` } }),
      req('/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cvTok}` },
        body: JSON.stringify({ question: 'Tìm văn bản về chuyển đổi số' }),
      }),
      req('/departments', { headers: { Authorization: `Bearer ${vtTok}` } }),
      req('/documents/flow-summary?direction=INCOMING', { headers: { Authorization: `Bearer ${vtTok}` } }),
      req('/documents/flow-summary?direction=OUTGOING', { headers: { Authorization: `Bearer ${vtTok}` } }),
    ]);
    assert.strictEqual(dash.status, 200);
    assert.strictEqual(tasks.status, 200);
    assert.strictEqual(arch.status, 200);
    assert.strictEqual(aiRes.status, 200);
    assert.strictEqual(deptsRes.status, 200);
    assert(deptsRes.data.departments.some((d) => d.Code === 'PHC_TH' && d.IsCentralDocHub === true));
    assert.strictEqual(flowIn.status, 200);
    assert.strictEqual(flowOut.status, 200);
    assert(flowIn.data.centralHub && flowIn.data.centralHub.Code === 'PHC_TH');
    console.log('8. Dashboard, Tasks, Archive, AI, PHC_TH CentralHub & FlowSummary OK');

    // Verify Admin SMTP Config API (ADMIN-only, never leaks pass) & Resend Credentials RBAC
    const [smtpGetAd, smtpGetCv, smtpPutBad, resendNonAdmin, resendNotFound] = await Promise.all([
      req('/admin/smtp-config', { headers: { Authorization: `Bearer ${adminTok}` } }),
      req('/admin/smtp-config', { headers: { Authorization: `Bearer ${cvTok}` } }),
      req('/admin/smtp-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
        body: JSON.stringify({ host: '', user: '' }),
      }),
      req('/users/999999/resend-credentials', { method: 'POST', headers: { Authorization: `Bearer ${cvTok}` } }),
      req('/users/999999/resend-credentials', { method: 'POST', headers: { Authorization: `Bearer ${adminTok}` } }),
    ]);
    assert.strictEqual(smtpGetAd.status, 200);
    assert(smtpGetAd.data.smtp && !('pass' in smtpGetAd.data.smtp), 'SMTP_PASS must never be returned by GET');
    assert.strictEqual(smtpGetCv.status, 403);
    assert.strictEqual(smtpPutBad.status, 400);
    assert.strictEqual(resendNonAdmin.status, 403);
    assert.strictEqual(resendNotFound.status, 404);
    console.log('9. Admin SMTP config endpoint & Resend Credentials RBAC OK');

    // Verify Safe Hard Delete for Users and Departments (E2E + Guards)
    const hubDept = deptsRes.data.departments.find((d) => d.IsCentralDocHub);
    const nonAdminDelDept = await req(`/departments/${hubDept.DepartmentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${cvTok}` },
    });
    assert.strictEqual(nonAdminDelDept.status, 403);

    const delHub = await req(`/departments/${hubDept.DepartmentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminTok}` },
    });
    assert.strictEqual(delHub.status, 400);

    const suffix = String(Date.now()).slice(-7);
    const tmpDeptRes = await req('/departments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({
        code: `TMP${suffix}`,
        name: `Đơn vị kiểm thử xóa ${suffix}`,
        unitType: 'Phòng ban',
      }),
    });
    assert.strictEqual(tmpDeptRes.status, 201, `Create temp dept failed: ${JSON.stringify(tmpDeptRes.data)}`);
    const tmpDeptId = tmpDeptRes.data.department.DepartmentId;

    const tmpUserRes = await req('/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({
        staffCode: `TMP${suffix}`,
        fullName: 'Cán bộ kiểm thử xóa',
        email: `tmp.${suffix}@qnu.edu.vn`,
        phone: `+8498${suffix}`,
        position: 'Chuyên viên',
        departmentId: tmpDeptId,
        roleCode: 'CHUYEN_VIEN',
        syncStaffRegistry: true,
      }),
    });
    assert.strictEqual(tmpUserRes.status, 201, `Create temp user failed: ${JSON.stringify(tmpUserRes.data)}`);
    const tmpUserId = tmpUserRes.data.user.UserId;

    // Non-empty dept blocked (409)
    const delNonEmptyDept = await req(`/departments/${tmpDeptId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminTok}` },
    });
    assert.strictEqual(delNonEmptyDept.status, 409);

    // Non-admin user delete blocked (403) & linked doc creator blocked (409)
    const usersList = await req('/users', { headers: { Authorization: `Bearer ${adminTok}` } });
    const cvUser = usersList.data.users.find((u) => u.Username === 'chuyenvien_qnu');
    const delLinkedUser = await req(`/users/${cvUser.UserId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminTok}` },
    });
    assert.strictEqual(delLinkedUser.status, 409);

    // Clean delete temp user -> then clean delete temp dept
    const delTmpUser = await req(`/users/${tmpUserId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminTok}` },
    });
    assert.strictEqual(delTmpUser.status, 200, `Delete temp user failed: ${JSON.stringify(delTmpUser.data)}`);

    const delTmpDept = await req(`/departments/${tmpDeptId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminTok}` },
    });
    assert.strictEqual(delTmpDept.status, 200, `Delete temp dept failed: ${JSON.stringify(delTmpDept.data)}`);
    console.log('10. Safe hard-delete for Users & Departments (RBAC + 400/409 guards + clean cascade) OK. ALL TESTS PASSED 100%!');
  } finally {
    serverProc.kill();
  }
}

main().catch((err) => {
  console.error('Verification FAILED:', err);
  process.exit(1);
});
