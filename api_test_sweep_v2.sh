#!/bin/bash
BASE_URL="http://192.168.100.69:5051"
RANDOM_ID=$RANDOM
EMAIL="testuser_$RANDOM_ID@example.com"
PASSWORD="password123"
TOKEN=""

echo "=== STARTING API TEST SWEEP V2 ==="

# 1. Signup
echo "Step 1: POST /auth/signup"
SIGNUP_RESP=$(curl -s -X POST "$BASE_URL/auth/signup" -H "Content-Type: application/json" -d "{\"email\":\"$EMAIL\", \"password\":\"$PASSWORD\", \"name\":\"Test User $RANDOM_ID\"}")
echo "$SIGNUP_RESP" | head -c 200; echo ""

# 2. Login
echo -e "\nStep 2: POST /auth/login"
LOGIN_RESP=$(curl -s -X POST "$BASE_URL/auth/login" -H "Content-Type: application/json" -d "{\"email\":\"$EMAIL\", \"password\":\"$PASSWORD\"}")
# Use python to extract token for reliability
TOKEN=$(echo "$LOGIN_RESP" | python3 -c "import sys, json; print(json.load(sys.stdin).get('data', {}).get('token', ''))" 2>/dev/null)
if [ -z "$TOKEN" ]; then
    # try top level token
    TOKEN=$(echo "$LOGIN_RESP" | python3 -c "import sys, json; print(json.load(sys.stdin).get('token', ''))" 2>/dev/null)
fi

echo "Extracted Token: ${TOKEN:0:10}..."

# 3. GET /me
echo -e "\nStep 3: GET /me"
curl -s -w "\nStatus: %{http_code}\n" -H "Authorization: Bearer $TOKEN" "$BASE_URL/me"

# 4. GET /stores
echo -e "\nStep 4: GET /stores"
STORES_RESP=$(curl -s -w "\nStatus: %{http_code}\n" "$BASE_URL/stores")
echo "$STORES_RESP" | head -c 200; echo ""

# 5. POST /stores (create)
echo -e "\nStep 5: POST /stores"
STORE_PAYLOAD="{\"name\":\"Test Store $RANDOM_ID\", \"address\":\"123 Main St\", \"city\":\"Test City\", \"category\":\"Grocery\", \"location\":{\"lat\":-1.28, \"lng\":36.82}}"
CREATE_STORE_RESP=$(curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "$STORE_PAYLOAD" "$BASE_URL/stores")
STORE_ID=$(echo "$CREATE_STORE_RESP" | python3 -c "import sys, json; d=json.load(sys.stdin); print(d.get('data', {}).get('id', d.get('id', '')))" 2>/dev/null)
echo "Created Store ID: $STORE_ID"

# 6. GET /stores/owner/me
echo -e "\nStep 6: GET /stores/owner/me"
curl -s -w "\nStatus: %{http_code}\n" -H "Authorization: Bearer $TOKEN" "$BASE_URL/stores/owner/me"

# 7. GET /stores/{id}/full
if [ ! -z "$STORE_ID" ]; then
    echo -e "\nStep 7: GET /stores/$STORE_ID/full"
    curl -s -w "\nStatus: %{http_code}\n" "$BASE_URL/stores/$STORE_ID/full"
fi

# 8. POST /products
if [ ! -z "$STORE_ID" ]; then
    echo -e "\nStep 8: POST /products"
    PROD_PAYLOAD="{\"store_id\":$STORE_ID, \"name\":\"Rice\", \"description\":\"Premium rice\", \"price\":500, \"stock_quantity\":100, \"category\":\"Grains\"}"
    curl -s -w "\nStatus: %{http_code}\n" -X POST "$BASE_URL/products" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "$PROD_PAYLOAD"
fi

# 10. GET /search?q=rice
echo -e "\nStep 10: GET /search?q=rice"
curl -s -w "\nStatus: %{http_code}\n" "$BASE_URL/search?q=rice"

# 11. GET /chats
echo -e "\nStep 11: GET /chats"
curl -s -w "\nStatus: %{http_code}\n" -H "Authorization: Bearer $TOKEN" "$BASE_URL/chats"

# 15. Payments
echo -e "\nStep 15: GET /payments/config"
curl -s -w "\nStatus: %{http_code}\n" -H "Authorization: Bearer $TOKEN" "$BASE_URL/payments/config"

echo -e "\n=== SWEEP COMPLETE ==="
