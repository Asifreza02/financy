export function sendSuccess(res, { statusCode = 200, data = null, meta = undefined }) {
  const payload = {
    success: true,
    data,
    requestId: res.locals.requestId,
  };
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

