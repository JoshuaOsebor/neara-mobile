const MAX_POSTGRES_INTEGER = 2147483647;

function isValidId(value) {
  return (
    /^\d{1,10}$/.test(String(value)) &&
    Number(value) > 0 &&
    Number(value) <= MAX_POSTGRES_INTEGER
  );
}

/** Answers 400 for a malformed id in the URL instead of a database error. */
function requireNumericIds(router, ...names) {
  names.forEach((name) => {
    router.param(name, (req, res, next, value) => {
      if (!isValidId(value)) {
        return res.status(400).json({ message: "Invalid id" });
      }

      return next();
    });
  });
}

module.exports = { isValidId, requireNumericIds };
