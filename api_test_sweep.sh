#!/bin/bash
BASE_URL="http://192.168.100.69:5051"
RANDOM_ID=$RANDOM
EMAIL="testuser_$RANDOM_ID@example.com"
PASSWORD="password123"
TOKEN=""
STORE_ID=""

echo "=== STARTING API TEST SWEEP ==="

# 1. Signup
echo "Step 1: POST /auth/signup"
SIGNUP_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X POST "$BASE_URL/auth/signup" -H "Content-Type: application/json" -d "{\"email\":\"$EMAIL\", \"password\":\"$PASSWORD\", \"name\":\"Test User $RANDOM_ID\"}")
SIGNUP_STATUS=$(echo "$SIGNUP_RESP" | sed -n '2p')
SIGNUP_TIME=$(echo "$SIGNUP_RESP" | sed -n '3p')
echo "Status: $SIGNUP_STATUS, Time: ${SIGNUP_TIME}s"
echo "Response: $(echo "$SIGNUP_RESP" | head -n 1)"

# 2. Login
echo -e "\nStep 2: POST /auth/login"
LOGIN_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X POST "$BASE_URL/auth/login" -H "Content-Type: application/json" -d "{\"email\":\"$EMAIL\", \"password\":\"$PASSWORD\"}")
LOGIN_STATUS=$(echo "$LOGIN_RESP" | sed -n '2p')
LOGIN_TIME=$(echo "$LOGIN_RESP" | sed -n '3p')
TOKEN=$(echo "$LOGIN_RESP" | head -n 1 | grep -o '"access_token":"[^"]*' | cut -d'"' -f4)
echo "Status: $LOGIN_STATUS, Time: ${LOGIN_TIME}s"
if [ ! -z "$TOKEN" ]; then echo "Token extracted successfully"; else echo "Failed to extract token"; fi

# 3. GET /me
echo -e "\nStep 3: GET /me"
ME_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/me" -H "Authorization: Bearer $TOKEN")
echo "Status: $(echo "$ME_RESP" | sed -n '2p'), Time: $(echo "$ME_RESP" | sed -n '3p')s"
echo "Response: $(echo "$ME_RESP" | head -n 1)"

# 4. GET /stores (public)
echo -e "\nStep 4: GET /stores"
STORES_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/stores")
echo "Status: $(echo "$STORES_RESP" | sed -n '2p'), Time: $(echo "$STORES_RESP" | sed -n '3p')s"

# 5. POST /stores (create)
echo -e "\nStep 5: POST /stores"
STORE_PAYLOAD="{\"name\":\"Test Store $RANDOM_ID\", \"address\":\"123 Main St\", \"city\":\"Test City\", \"category\":\"Grocery\", \"location\":{\"lat\":-1.28, \"lng\":36.82}}"
CREATE_STORE_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X POST "$BASE_URL/stores" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "$STORE_PAYLOAD")
STORE_ID=$(echo "$CREATE_STORE_RESP" | head -n 1 | grep -o '"id":[0-9]*' | cut -d':' -f2)
echo "Status: $(echo "$CREATE_STORE_RESP" | sed -n '2p'), Time: $(echo "$CREATE_STORE_RESP" | sed -n '3p')s"
echo "ID: $STORE_ID"

# 6. GET /stores/owner/me
echo -e "\nStep 6: GET /stores/owner/me"
OWNER_STORES=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/stores/owner/me" -H "Authorization: Bearer $TOKEN")
echo "Status: $(echo "$OWNER_STORES" | sed -n '2p')"

# 7. GET /stores/{id}/full
if [ ! -z "$STORE_ID" ]; then
    echo -e "\nStep 7: GET /stores/$STORE_ID/full"
    FULL_STORE=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/stores/$STORE_ID/full")
    echo "Status: $(echo "$FULL_STORE" | sed -n '2p')"
fi

# 8. POST /products
if [ ! -z "$STORE_ID" ]; then
    echo -e "\nStep 8: POST /products"
    PROD_PAYLOAD="{\"store_id\":$STORE_ID, \"name\":\"Rice\", \"description\":\"Premium rice\", \"price\":500, \"stock_quantity\":100, \"category\":\"Grains\"}"
    PROD_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X POST "$BASE_URL/products" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "$PROD_PAYLOAD")
    echo "Status: $(echo "$PROD_RESP" | sed -n '2p')"
fi

# 9. GET /products?store_id=...
if [ ! -z "$STORE_ID" ]; then
    echo -e "\nStep 9: GET /products?store_id=$STORE_ID"
    LIST_PROD=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/products?store_id=$STORE_ID")
    echo "Status: $(echo "$LIST_PROD" | sed -n '2p')"
fi

# 10. GET /search?q=rice
echo -e "\nStep 10: GET /search?q=rice"
SEARCH_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/search?q=rice")
echo "Status: $(echo "$SEARCH_RESP" | sed -n '2p')"

# 11. GET /chats?role=user
echo -e "\nStep 11: GET /chats?role=user"
CHATS_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/chats?role=user" -H "Authorization: Bearer $TOKEN")
echo "Status: $(echo "$CHATS_RESP" | sed -n '2p')"

# 12. GET /notifications/test
echo -e "\nStep 12a: GET /notifications/test (No Token)"
NOTIF_TEST_1=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/notifications/test")
echo "Status: $(echo "$NOTIF_TEST_1" | sed -n '2p')"
echo -e "Step 12b: GET /notifications/test (With Token)"
NOTIF_TEST_2=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/notifications/test" -H "Authorization: Bearer $TOKEN")
echo "Status: $(echo "$NOTIF_TEST_2" | sed -n '2p')"

# 13. POST /notifications/register-token
echo -e "\nStep 13: POST /notifications/register-token"
REG_NOTIF=$(curl -s -w "\n%{http_code}\n%{time_total}" -X POST "$BASE_URL/notifications/register-token" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "{\"token\":\"ExponentPushToken[dummy_123]\"}")
echo "Status: $(echo "$REG_NOTIF" | sed -n '2p')"

# 14. GET /admin
echo -e "\nStep 14: GET /admin"
ADMIN_RESP=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/admin" -H "Authorization: Bearer $TOKEN")
echo "Status: $(echo "$ADMIN_RESP" | sed -n '2p') (Expected 401 or 403 for non-admin)"

# 15. Payments
echo -e "\nStep 15a: GET /payments/config"
PAY_CONFIG=$(curl -s -w "\n%{http_code}\n%{time_total}" -X GET "$BASE_URL/payments/config")
echo "Status: $(echo "$PAY_CONFIG" | sed -n '2p')"
echo -e "Step 15b: POST /payments/init-payment"
PAY_INIT=$(curl -s -w "\n%{http_code}\n%{time_total}" -X POST "$BASE_URL/payments/init-payment" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "{\"amount\":1000, \"currency\":\"KES\"}")
echo "Status: $(echo "$PAY_INIT" | sed -n '2p')"

echo -e "\n=== SWEEP COMPLETE ==="
