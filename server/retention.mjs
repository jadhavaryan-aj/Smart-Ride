// Only finalized applications older than the selected retention period qualify.
export function reviewedImages(sql, days, apply = false) {
  if (!Number.isSafeInteger(days) || days < 1 || days > 36500) throw Error('Specify a positive retention period in days.');
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  sql.exec('BEGIN IMMEDIATE');
  try {
    const ids = sql.prepare(`SELECT v.user_id FROM campus_verifications v JOIN documents d ON d.user_id=v.user_id
      WHERE v.status IN ('verified','rejected') AND julianday(v.reviewed_at)<julianday(?)
      AND julianday(v.document_uploaded_at)<=julianday(v.reviewed_at)`).all(cutoff);
    if (apply) {
      const remove = sql.prepare('DELETE FROM documents WHERE user_id=?');
      const clear = sql.prepare('UPDATE campus_verifications SET document_path=NULL, document_uploaded_at=NULL WHERE user_id=?');
      for (const row of ids) {
        remove.run(row.user_id);
        clear.run(row.user_id);
      }
    }
    sql.exec('COMMIT');
    return ids.length;
  } catch (error) {
    sql.exec('ROLLBACK');
    throw error;
  }
}
