import { ApiError } from '../utils/ApiError.js';

/**
 * Validates req.body, req.query, and/or req.params against Zod schemas.
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const details = [];

    for (const target of ['params', 'query', 'body']) {
      const schema = schemas[target];
      if (!schema) continue;

      const result = schema.safeParse(req[target]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          details.push({
            location: target,
            field: issue.path.join('.') || target,
            issue: issue.message,
          });
        }
      } else {
        req[target] = result.data;
      }
    }

    if (details.length > 0) {
      return next(ApiError.badRequest('Request validation failed', details, 'VALIDATION_ERROR'));
    }

    return next();
  };
}

