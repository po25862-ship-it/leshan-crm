const { createHash, randomUUID } = require('node:crypto');
const { surveyTarget } = require('../../src/lib/propertySurveyTarget');
const { fail } = require('./property-survey-service');

const bucketName = 'leshan-crm.firebasestorage.app';
const defaultBucket = () => require('firebase-admin/storage').getStorage().bucket(bucketName);

function imageBytes(value) {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof value === 'string' && value.startsWith(prefix) && value.length < 2900000) {
    const bytes = Buffer.from(value.slice(prefix.length), 'base64');
    if (bytes.length > 4 && bytes.readUIntBE(0,3) === 0xffd8ff && bytes.readUInt16BE(bytes.length-2) === 0xffd9) return bytes;
  }
  throw fail(400, '物調圖片無效或過大，請重新產生預覽。');
}

// Only the rendered sheet is shared. The source, notes and original photo stay in the private record.
async function attachSurvey(db, uid, body, getBucket = defaultBucket) {
  const { id, revision, propertyId } = body;
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id) || !Number.isSafeInteger(revision) ||
      typeof propertyId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(propertyId)) throw fail(400,'請重新載入案件。');
  const survey = db.collection('propertySurveys').doc(uid).collection('cases').doc(id);
  const property = db.collection('properties').doc(propertyId);
  const key = createHash('sha256').update(JSON.stringify([uid,id])).digest('hex');
  const prefix = 'properties/' + propertyId + '/sheets/survey-' + key + '-';
  function check(snap, listing) {
    if (!snap.exists || snap.data().revision !== revision) throw fail(409,'物調已更新，請重新載入最新版本。');
    if (!listing.exists) throw fail(404,'找不到對應物件。');
    const record = snap.data();
    const target = surveyTarget(record, [{...listing.data(), id: propertyId}]);
    if (!target.property) throw fail(409,target.reason);
    const sheetFiles = target.property.sheetFiles || [];
    const existing = sheetFiles.find(f => f.surveyKey === key);
    if (existing?.surveyRevision > revision) throw fail(409,'物件已有較新的版本。');
    return { record, sheetFiles, existing, current: existing?.surveyRevision === revision };
  }
  const bytes = imageBytes(body.image);
  const initial = check(...await Promise.all([survey.get(), property.get()]));
  if (initial.current) return { sheetFiles: initial.sheetFiles };
  const bucket = getBucket();
  const path = prefix + randomUUID() + '.jpg';
  const token = randomUUID();
  const url = 'https://firebasestorage.googleapis.com/v0/b/' + bucketName + '/o/' + encodeURIComponent(path) + '?alt=media&token=' + token;
  await bucket.file(path).save(bytes, {resumable:false, metadata:{contentType:'image/jpeg',metadata:{firebaseStorageDownloadTokens:token}}});
  const discard = async name => {
    try { await bucket.file(name).delete({ignoreNotFound:true}); }
    catch { console.warn('Survey attachment cleanup failed'); }
  };
  let result;
  try {
    result = await db.runTransaction(async tx => {
      const {record, sheetFiles, current} = check(await tx.get(survey), await tx.get(property));
      if (current) return { sheetFiles, discardPath:path };
      const file = { name:record.salesData.case_name + '_物調.jpg', url, type:'image/jpeg',
        uploadedAt:new Date().toISOString(), surveyKey:key, surveyRevision:revision };
      const next = [file, ...sheetFiles.filter(f => f.surveyKey !== key)];
      tx.update(property,{sheetFiles:next});
      tx.update(survey,{crmPropertyId:propertyId, attachment:{path,revision}});
      return {sheetFiles:next, discardPath:record.attachment?.path};
    });
  } catch (error) {
    // Only discard on a definite precondition failure, never an ambiguous commit timeout.
    if (error.statusCode === 409 || error.statusCode === 404) await discard(path);
    throw error;
  }
  const old = result.discardPath;
  if (old?.startsWith(prefix) && /^[a-f0-9-]{36}\.jpg$/.test(old.slice(prefix.length))) await discard(old);
  return {sheetFiles:result.sheetFiles};
}
module.exports = {attachSurvey};
