export function bookError(code, message, status = 400, details = null) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

export function bookJsonError(error) {
  const known = typeof error?.code === 'string' && Number(error?.status) >= 400;
  if (!known) console.error('[books] failed', { name: error?.name, code: error?.code });
  return Response.json({ error: {
    code: known ? error.code : 'INTERNAL_ERROR',
    message: known && Number(error.status) < 500 ? error.message : 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง',
    ...(known && error.details ? error.details : {}),
  } }, { status: known ? error.status : 500 });
}

export function positiveId(value, name = 'id') {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    throw bookError('INVALID_ID', `${name} ต้องเป็นจำนวนเต็มบวก`);
  return value;
}
