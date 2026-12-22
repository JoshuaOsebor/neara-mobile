// Neara's free plan: 2 chat messages a month for anyone without Pro, whether
// they write as a customer or reply as a store owner. The month starts on the
// 1st in Lagos time, and the count comes from the messages actually sent, so
// there is no counter to reset.

const FREE_CHAT_MESSAGE_LIMIT = 2;

function sentThisMonthSql(userIdSql) {
  return `(
    SELECT COUNT(*)::INT
    FROM messages month_messages
    WHERE month_messages.sender_id = ${userIdSql}
      AND month_messages.created_at >=
        (date_trunc('month', NOW() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos')
  )`;
}

module.exports = { FREE_CHAT_MESSAGE_LIMIT, sentThisMonthSql };
