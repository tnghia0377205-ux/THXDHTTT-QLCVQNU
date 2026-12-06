/**
 * Bộ chuyển đổi tương thích kép T-SQL -> PostgreSQL (node-postgres)
 * Cho phép giữ nguyên toàn bộ codebase vận hành trên Windows SQL Server 2022
 * đồng thời chạy mượt 100% trên PostgreSQL Cloud (Neon / Supabase / Render / Koyeb).
 */

const SCHEMA_COLUMNS = [
  'FileName', 'Checksum', 'AppliedAt',
  'RoleId', 'Code', 'Name', 'Description',
  'PermissionId', 'Module',
  'DepartmentId', 'UnitType', 'ParentId', 'HeadUserId', 'IsActive', 'IsCentralDocHub',
  'RoleDescription', 'MergedIntoDepartmentId', 'CreatedAt', 'UpdatedAt',
  'StaffCode', 'FullName', 'Position', 'OfficialEmail', 'OfficialPhone', 'IsEligible',
  'UserId', 'Username', 'PasswordHash', 'Email', 'Phone', 'EmailVerified', 'PhoneVerified',
  'RoleCode', 'AccountStatus', 'MfaEnabled', 'MfaSecret', 'TotpSecret',
  'ActivationTokenHash', 'ActivationExpiresAt', 'MustChangePassword', 'PasswordChangedAt',
  'FailedLoginAttempts', 'LockedUntil', 'LastLoginAt',
  'AssignedBy', 'AssignedAt',
  'HistoryId', 'OldDepartmentId', 'NewDepartmentId', 'OldPosition', 'NewPosition',
  'OldRoleCode', 'NewRoleCode', 'Reason', 'ChangedBy', 'ChangedAt',
  'SessionId', 'RefreshTokenHash', 'DeviceInfo', 'IpAddress', 'IsRevoked', 'ExpiresAt', 'LastUsedAt',
  'VerificationId', 'Channel', 'Target', 'CodeHash', 'VerifiedAt',
  'SequenceKey', 'Prefix', 'LastValue',
  'DocumentId', 'Direction', 'IncomingNumber', 'DocumentNumber', 'Title', 'ContentSummary',
  'DocumentType', 'CategoryField', 'IssuingOrg', 'SignerName', 'IssueDate', 'ReceivedDate', 'DueDate',
  'Confidentiality', 'Urgency', 'Status', 'ApprovalLevelRequired', 'CurrentApprovalLevel',
  'VersionLock', 'AssignedUnitId', 'CreatedBy', 'ApprovedBy', 'SignedBy', 'PublishedBy',
  'PublishedAt', 'ArchivedAt', 'ArchiveBoxCode', 'RetentionYears', 'RecallReason', 'RecalledAt',
  'ReplacedByDocumentId', 'IsDeleted', 'DeletedAt', 'DeletedBy', 'AiSummary', 'AiSuggestedUnit', 'RowVer',
  'AttachmentId', 'VersionNumber', 'OriginalName', 'StoredName', 'MimeType', 'SizeBytes',
  'Sha256Hash', 'VirusScanStatus', 'IsOfficialSigned', 'UploadedBy', 'UploadedAt',
  'VersionId', 'ChangeNote',
  'TaskId', 'AssignedToUserId', 'AssignedByUserId', 'RoleInTask', 'Instruction', 'Priority',
  'ExtendedDueDate', 'ExtensionReason', 'ExtensionStatus', 'ProgressPercent', 'ResultReport',
  'ReturnReason', 'AcknowledgedAt', 'CompletedAt', 'ApprovedAt',
  'ActionType', 'OldAssigneeId', 'NewAssigneeId', 'OldDueDate', 'NewDueDate',
  'ApprovalId', 'StepOrder', 'ApproverUserId', 'Decision', 'Comment', 'DecidedAt',
  'SignatureId', 'SignerUserId', 'CertificateSerial', 'SignatureHash', 'Algorithm',
  'PublicKeyPem', 'SignedDigest', 'SignedAt', 'VerificationStatus',
  'RecipientId', 'ExternalOrgName', 'DeliveryStatus', 'ConfirmedBy', 'ConfirmedAt',
  'DispatchId', 'DispatchedBy', 'DispatchChannel', 'TrackingCode', 'DispatchedAt', 'Notes',
  'FromStatus', 'ToStatus', 'Note',
  'TemplateId', 'TitleTemplate', 'BodyTemplate',
  'DelegationId', 'FromUserId', 'ToUserId', 'ScopeDepartmentId', 'PermissionsCsv', 'StartDate', 'EndDate',
  'ConfigKey', 'ConfigGroup', 'ConfigValue', 'UpdatedBy',
  'BackupId', 'BackupType', 'FilePath', 'VerifiedAt',
  'NotificationId', 'Type', 'Message', 'RelatedEntityType', 'RelatedEntityId', 'IsRead', 'ReadAt',
  'EventId', 'EventType', 'Severity', 'Details', 'Resolved',
  'AuditLogId', 'Action', 'EntityType', 'EntityId', 'BeforeData', 'AfterData',
  'UserAgent', 'RequestId', 'Result', 'PrevHash', 'EntryHash',
  'EmailLogId', 'RecipientEmail', 'Subject', 'EmailType', 'MessageId', 'ErrorMessage', 'SentBy',
  // Common aggregate / return aliases
  'ok', 'dbName', 'Total', 'Cnt', 'AttachmentCount', 'TaskCount', 'SignatureCount',
  'LinkedCount', 'UserCount', 'ChildDeptCount', 'DocCount', 'RecipientCount', 'DelegationCount',
];

const SCHEMA_COL_MAP = Object.fromEntries(SCHEMA_COLUMNS.map((c) => [c.toLowerCase(), c]));

const BOOLEAN_COLS = new Set([
  'isactive',
  'iscentraldochub',
  'isdeleted',
  'isrevoked',
  'isread',
  'emailverified',
  'phoneverified',
  'mfaenabled',
  'mustchangepassword',
  'iseligible',
  'versionlock',
  'isofficialsigned',
  'resolved',
]);

const BOOLEAN_COL_REGEX_PART = Array.from(BOOLEAN_COLS).join('|');

/**
 * Tách các chuỗi string literal ('...') ra placeholder an toàn trước khi biến đổi SQL,
 * sau đó khôi phục lại nguyên văn (chuyển N'...' -> '...').
 */
function maskStringLiterals(sql) {
  const literals = [];
  let out = '';
  let i = 0;
  while (i < sql.length) {
    if ((sql[i] === 'N' || sql[i] === 'n') && sql[i + 1] === "'") {
      i += 1; // bỏ tiền tố N của T-SQL N'...'
    }
    if (sql[i] === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") {
          j += 2;
        } else if (sql[j] === "'") {
          j += 1;
          break;
        } else {
          j += 1;
        }
      }
      const token = `__SQLSTR_${literals.length}__`;
      literals.push(sql.slice(i, j));
      out += token;
      i = j;
    } else {
      out += sql[i];
      i += 1;
    }
  }
  return { masked: out, literals };
}

function unmaskStringLiterals(sql, literals) {
  return sql.replace(/__SQLSTR_(\d+)__/g, (_, idx) => literals[Number(idx)]);
}

/**
 * Biến đổi lời gọi hàm có ngoặc lồng nhau chính xác (không bị gãy bởi regex thông thường).
 */
function transformFunctionCalls(sql, fnName, replacer) {
  const re = new RegExp(`\\b${fnName}\\s*\\(`, 'gi');
  let result = '';
  let lastIndex = 0;
  let match;

  while ((match = re.exec(sql)) !== null) {
    // Sau khi thay đổi sql bên trong đệ quy/vòng lặp, tránh dính trùng
    if (match.index < lastIndex) continue;
    result += sql.slice(lastIndex, match.index);

    const argsStart = match.index + match[0].length;
    let depth = 1;
    let pos = argsStart;
    const rawArgs = [];
    let currentStart = argsStart;

    while (pos < sql.length && depth > 0) {
      const ch = sql[pos];
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          rawArgs.push(sql.slice(currentStart, pos).trim());
          break;
        }
      } else if (ch === ',' && depth === 1) {
        rawArgs.push(sql.slice(currentStart, pos).trim());
        currentStart = pos + 1;
      }
      pos += 1;
    }

    if (depth === 0) {
      const innerArgs = rawArgs.map((arg) => transformFunctionCalls(arg, fnName, replacer));
      result += replacer(innerArgs);
      lastIndex = pos + 1;
      re.lastIndex = lastIndex;
    } else {
      result += match[0];
      lastIndex = argsStart;
    }
  }

  result += sql.slice(lastIndex);
  return result;
}

function extractAliasMap(sql) {
  const aliasMap = {};
  const re = /\bAS\s+("?)([A-Za-z_][A-Za-z0-9_]*)\1/gi;
  let m;
  while ((m = re.exec(sql)) !== null) {
    aliasMap[m[2].toLowerCase()] = m[2];
  }
  return aliasMap;
}

function coerceBooleanForColumn(colName, val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const s = String(val).trim().toLowerCase();
  return s === 'true' || s === '1';
}

function splitTopLevelCommas(str) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(str.slice(start).trim());
  return parts;
}

function translateSqlToPostgres(tsql, params = {}) {
  const aliasMap = extractAliasMap(tsql);
  const { masked, literals } = maskStringLiterals(tsql);
  let sql = masked;

  // 1. Cơ bản: dbo., SYSDATETIME(), GETDATE(), ISNULL, LEN, CAST AS FLOAT
  sql = sql.replace(/\bdbo\./gi, '');
  sql = sql.replace(/\bSYSDATETIME\s*\(\s*\)/gi, 'NOW()');
  sql = sql.replace(/\bGETDATE\s*\(\s*\)/gi, 'NOW()');
  sql = sql.replace(/\bISNULL\s*\(/gi, 'COALESCE(');
  sql = sql.replace(/\bLEN\s*\(/gi, 'LENGTH(');
  sql = sql.replace(/\bAS\s+FLOAT\b/gi, 'AS DOUBLE PRECISION');
  sql = sql.replace(/\bDB_NAME\s*\(\s*\)/gi, 'current_database()');

  // 2. LIKE -> ILIKE để khớp hành vi không phân biệt hoa thường mặc định của SQL Server
  sql = sql.replace(/\bNOT\s+LIKE\b/gi, 'NOT ILIKE');
  sql = sql.replace(/\bLIKE\b/gi, 'ILIKE');

  // 3. Table hints WITH (UPDLOCK, HOLDLOCK) / WITH (UPDLOCK, ROWLOCK) / WITH (NOLOCK)
  let addForUpdate = false;
  sql = sql.replace(/\bWITH\s*\(\s*([^)]+)\s*\)/gi, (_, hint) => {
    if (/UPDLOCK/i.test(hint) && /^\s*SELECT\b/i.test(sql)) {
      addForUpdate = true;
    }
    return '';
  });

  // 4. YEAR(...), DATEADD(...), DATEDIFF(...)
  sql = transformFunctionCalls(sql, 'YEAR', ([expr]) => `EXTRACT(YEAR FROM (${expr}))::int`);
  sql = transformFunctionCalls(sql, 'DATEADD', ([unit, num, base]) => {
    const u = String(unit || '').trim().toUpperCase();
    const pgUnit = u === 'DAY' ? 'day' : u === 'HOUR' ? 'hour' : u === 'MINUTE' ? 'minute' : 'second';
    return `((${base}) + ((${num}) * INTERVAL '1 ${pgUnit}'))`;
  });
  sql = transformFunctionCalls(sql, 'DATEDIFF', ([unit, a, b]) => {
    const u = String(unit || '').trim().toUpperCase();
    const div = u === 'DAY' ? '86400.0' : u === 'HOUR' ? '3600.0' : u === 'MINUTE' ? '60.0' : '1.0';
    return `(EXTRACT(EPOCH FROM ((${b}) - (${a}))) / ${div})`;
  });

  // 5. Chuẩn hóa so sánh BOOLEAN với 1/0 cho các cột BOOLEAN
  const cmpRe = new RegExp(`((?:[A-Za-z_][A-Za-z0-9_]*\\.)?(?:${BOOLEAN_COL_REGEX_PART}))\\s*(=|<>)\\s*(1|0)\\b`, 'gi');
  sql = sql.replace(cmpRe, (_, col, op, bit) => `${col} ${op} ${bit === '1' ? 'TRUE' : 'FALSE'}`);

  const setLitRe = new RegExp(`\\b(${BOOLEAN_COL_REGEX_PART})\\s*=\\s*(1|0)\\b`, 'gi');
  sql = sql.replace(setLitRe, (_, col, bit) => `${col} = ${bit === '1' ? 'TRUE' : 'FALSE'}`);

  // 6. Phát hiện các @param gắn trực tiếp vào cột BOOLEAN trong INSERT / UPDATE để ép kiểu JS boolean
  const boolParams = new Set();
  const assignBoolParamRe = new RegExp(`((?:[A-Za-z_][A-Za-z0-9_]*\\.)?(?:${BOOLEAN_COL_REGEX_PART}))\\s*=\\s*@([A-Za-z_][A-Za-z0-9_]*)\\b`, 'gi');
  let bm;
  while ((bm = assignBoolParamRe.exec(sql)) !== null) {
    boolParams.add(bm[2]);
  }

  const insertMatch = sql.match(/\bINSERT\s+INTO\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]+)\)\s*(?:OUTPUT\s+[^\r\n]+?\s*)?\bVALUES\s*\(/i);
  if (insertMatch) {
    const valStart = insertMatch.index + insertMatch[0].length;
    let depth = 1;
    let valEnd = valStart;
    while (valEnd < sql.length && depth > 0) {
      if (sql[valEnd] === '(') depth += 1;
      else if (sql[valEnd] === ')') depth -= 1;
      if (depth > 0) valEnd += 1;
    }
    if (depth === 0) {
      const cols = splitTopLevelCommas(insertMatch[1]).map((c) => c.toLowerCase());
      const rawTuple = sql.slice(valStart, valEnd);
      const vals = splitTopLevelCommas(rawTuple);
      cols.forEach((c, idx) => {
        if (BOOLEAN_COLS.has(c) && vals[idx] !== undefined) {
          const pm = vals[idx].match(/^@([A-Za-z_][A-Za-z0-9_]*)$/);
          if (pm) boolParams.add(pm[1]);
          else if (vals[idx] === '1' || vals[idx] === '0') {
            vals[idx] = vals[idx] === '1' ? 'TRUE' : 'FALSE';
          }
        }
      });
      sql = sql.slice(0, valStart) + vals.join(', ') + sql.slice(valEnd);
    }
  }

  // 7. OUTPUT INSERTED.* / OUTPUT INSERTED.col1, INSERTED.col2 -> RETURNING ...
  let returningClause = '';
  sql = sql.replace(/\bOUTPUT\s+(INSERTED\.[^\r\n]+?)(?=\s+(?:VALUES|WHERE)\b)/i, (_, outExpr) => {
    returningClause = outExpr.replace(/\bINSERTED\./gi, '').trim();
    return '';
  });

  // 8. OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY -> LIMIT @pageSize OFFSET @offset
  sql = sql.replace(/\bOFFSET\s+(@[A-Za-z_][A-Za-z0-9_]*|\d+)\s+ROWS\s+FETCH\s+NEXT\s+(@[A-Za-z_][A-Za-z0-9_]*|\d+)\s+ROWS\s+ONLY\b/gi, 'LIMIT $2 OFFSET $1');

  // 9. SELECT [DISTINCT] TOP N -> SELECT [DISTINCT] ... LIMIT N (ở đầu query hoặc cuối subquery)
  let outerLimit = null;
  if (/^\s*SELECT\s+(?:DISTINCT\s+)?TOP\s+(\d+)\b/i.test(sql)) {
    sql = sql.replace(/^\s*SELECT\s+(DISTINCT\s+)?TOP\s+(\d+)\b/i, (_, dist, n) => {
      outerLimit = n;
      return `SELECT ${dist || ''}`;
    });
  }
  // Subquery TOP 1 đơn giản
  sql = sql.replace(/\(\s*SELECT\s+(DISTINCT\s+)?TOP\s+(\d+)\b([\s\S]*?)\)/gi, (full, dist, n, body) => {
    return `(SELECT ${dist || ''}${body} LIMIT ${n})`;
  });

  if (outerLimit !== null) {
    sql = `${sql.trimEnd()} LIMIT ${outerLimit}`;
  }
  if (addForUpdate) {
    sql = `${sql.trimEnd()} FOR UPDATE`;
  }
  if (returningClause) {
    sql = `${sql.trimEnd()} RETURNING ${returningClause}`;
  }

  // 10. Chuyển @param -> $1, $2... (giá trị null/undefined thay trực tiếp bằng NULL để tránh lỗi inference trên PostgreSQL)
  const pgValues = [];
  const paramIndexMap = new Map();
  sql = sql.replace(/@([A-Za-z_][A-Za-z0-9_]*)\b/g, (_, name) => {
    let val = Object.prototype.hasOwnProperty.call(params, name) ? params[name] : undefined;
    if (val === undefined || val === null) {
      return 'NULL';
    }
    if (boolParams.has(name)) {
      val = coerceBooleanForColumn(name, val);
    }
    const key = `${name}:${typeof val === 'boolean' ? 'bool' : 'std'}`;
    if (!paramIndexMap.has(key)) {
      pgValues.push(val);
      paramIndexMap.set(key, pgValues.length);
    }
    return `$${paramIndexMap.get(key)}`;
  });

  sql = unmaskStringLiterals(sql, literals);
  return { sql, values: pgValues, aliasMap };
}

function restoreRowCase(row, aliasMap = {}) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    const lk = k.toLowerCase();
    const properKey = aliasMap[lk] || SCHEMA_COL_MAP[lk] || k;
    out[properKey] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

module.exports = {
  translateSqlToPostgres,
  restoreRowCase,
};
