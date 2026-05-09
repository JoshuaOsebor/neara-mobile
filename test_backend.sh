#!/bin/bash

BASE_URL="http://192.168.100.69:5051"
TIMESTAMP=$(date +%s%N | cut -b1-13)
TEST_EMAIL="test${TIMESTAMP}@example.com"
TEST_EMAIL_2="test${TIMESTAMP}2@example.com"
TOKEN=""
STORE_ID=""
PRODUCT_ID=""

echo "=========================================="
echo "BACKEND INTEGRATION TEST SUITE"
echo "=========================================="
echo "Base URL: $BASE_URL"
echo "Test Email: $TEST_EMAIL"
echo ""

# Helper function to test endpoints
test_endpoint() {
    local METHOD=$1
    local ENDPOINT=$2
    local DATA=$3
    local AUTH=$4
    local DESC=$5
    
    echo "---"
    echo "TEST: $DESC"
    echo "Request: $METHOD $ENDPOINT"
    
    if [ ! -z "$DATA" ]; then
        echo "Data: $DATA"
    fi
    
    CMD="curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X $METHOD"
    
    if [ ! -z "$AUTH" ]; then
        CMD="$CMD -H 'Authorization: Bearer $AUTH'"
    fi
    
    CMD="$CMD -H 'Content-Type: application/json'"
    
    if [ ! -z "$DATA" ]; then
        CMD="$CMD -d '$DATA'"
    fi
    
    CMD="$CMD $BASE_URL$ENDPOINT"
    
    RESPONSE=$(eval $CMD)
    echo "$RESPONSE"
    echo ""
}

# ===== AUTH TESTS =====
echo "===== AUTH TESTS ====="

# Test 1: Signup
echo "Test 1: Signup - Valid user"
SIGNUP_DATA="{\"name\":\"Test User\",\"email\":\"$TEST_EMAIL\",\"password\":\"TestPass123!\"}"
SIGNUP_RESPONSE=$(curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H 'Content-Type: application/json' -d "$SIGNUP_DATA" "$BASE_URL/auth/signup")
echo "$SIGNUP_RESPONSE"
TOKEN=$(echo "$SIGNUP_RESPONSE" | grep -o '"token":"[^"]*"' | head -1 | cut -d'"' -f4)
USER_ID=$(echo "$SIGNUP_RESPONSE" | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
echo "Extracted Token: $TOKEN"
echo ""

# Test 2: Signup duplicate prevention
echo "Test 2: Signup - Duplicate email (should fail)"
DUPLICATE_DATA="{\"name\":\"Another User\",\"email\":\"$TEST_EMAIL\",\"password\":\"AnotherPass123!\"}"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H 'Content-Type: application/json' -d "$DUPLICATE_DATA" "$BASE_URL/auth/signup"
echo ""

# Test 3: Signup with invalid password
echo "Test 3: Signup - Invalid password (too short)"
INVALID_PASS="{\"name\":\"Test\",\"email\":\"$TEST_EMAIL_2\",\"password\":\"123\"}"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H 'Content-Type: application/json' -d "$INVALID_PASS" "$BASE_URL/auth/signup"
echo ""

# Test 4: Login
echo "Test 4: Login - Valid credentials"
LOGIN_DATA="{\"email\":\"$TEST_EMAIL\",\"password\":\"TestPass123!\"}"
LOGIN_RESPONSE=$(curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H 'Content-Type: application/json' -d "$LOGIN_DATA" "$BASE_URL/auth/login")
echo "$LOGIN_RESPONSE"
LOGIN_TOKEN=$(echo "$LOGIN_RESPONSE" | grep -o '"token":"[^"]*"' | head -1 | cut -d'"' -f4)
echo "Login Token: $LOGIN_TOKEN"
echo ""

# Test 5: Login with wrong password
echo "Test 5: Login - Wrong password"
WRONG_PASS="{\"email\":\"$TEST_EMAIL\",\"password\":\"WrongPass123!\"}"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H 'Content-Type: application/json' -d "$WRONG_PASS" "$BASE_URL/auth/login"
echo ""

# Test 6: Get auth/me with valid token
echo "Test 6: GET /auth/me - Valid token"
if [ ! -z "$LOGIN_TOKEN" ]; then
    curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H "Authorization: Bearer $LOGIN_TOKEN" -H 'Content-Type: application/json' "$BASE_URL/auth/me"
else
    echo "No token available"
fi
echo ""

# Test 7: Get auth/me with invalid token
echo "Test 7: GET /auth/me - Invalid token"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H "Authorization: Bearer invalid_token" -H 'Content-Type: application/json' "$BASE_URL/auth/me"
echo ""

# Test 8: Get auth/me without token
echo "Test 8: GET /auth/me - No token"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/auth/me"
echo ""

# ===== STORE TESTS =====
echo "===== STORE TESTS ====="

# Test 9: Create store (with auth)
echo "Test 9: POST /stores - Create store"
if [ ! -z "$LOGIN_TOKEN" ]; then
    STORE_DATA="{\"name\":\"Test Store\",\"description\":\"A test store\",\"location\":\"Test Location\",\"is_public\":true}"
    STORE_RESPONSE=$(curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H "Authorization: Bearer $LOGIN_TOKEN" -H 'Content-Type: application/json' -d "$STORE_DATA" "$BASE_URL/stores")
    echo "$STORE_RESPONSE"
    STORE_ID=$(echo "$STORE_RESPONSE" | grep -o '"id":[0-9]*' | head -1 | cut -d':' -f2)
    echo "Extracted Store ID: $STORE_ID"
else
    echo "No token available"
fi
echo ""

# Test 10: Create store without auth
echo "Test 10: POST /stores - No auth (should fail)"
STORE_DATA="{\"name\":\"Unauthorized Store\",\"description\":\"Should fail\",\"location\":\"Somewhere\",\"is_public\":true}"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H 'Content-Type: application/json' -d "$STORE_DATA" "$BASE_URL/stores"
echo ""

# Test 11: Get public stores
echo "Test 11: GET /stores/public - List public stores"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/stores/public"
echo ""

# Test 12: Get all stores (may need auth)
echo "Test 12: GET /stores - List all stores"
if [ ! -z "$LOGIN_TOKEN" ]; then
    curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H "Authorization: Bearer $LOGIN_TOKEN" -H 'Content-Type: application/json' "$BASE_URL/stores"
else
    curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/stores"
fi
echo ""

# ===== PRODUCT TESTS =====
echo "===== PRODUCT TESTS ====="

# Test 13: Get products (without store_id)
echo "Test 13: GET /products - List all products"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/products"
echo ""

# Test 14: Get products for specific store
echo "Test 14: GET /products?store_id=1 - Products for store 1"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/products?store_id=1"
echo ""

# Test 15: Create product (with auth)
echo "Test 15: POST /products - Create product"
if [ ! -z "$LOGIN_TOKEN" ]; then
    PRODUCT_DATA="{\"name\":\"Test Product\",\"description\":\"A test product\",\"price\":99.99,\"store_id\":$STORE_ID}"
    PRODUCT_RESPONSE=$(curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H "Authorization: Bearer $LOGIN_TOKEN" -H 'Content-Type: application/json' -d "$PRODUCT_DATA" "$BASE_URL/products")
    echo "$PRODUCT_RESPONSE"
    PRODUCT_ID=$(echo "$PRODUCT_RESPONSE" | grep -o '"id":[0-9]*' | head -1 | cut -d':' -f2)
    echo "Extracted Product ID: $PRODUCT_ID"
else
    echo "No token available"
fi
echo ""

# Test 16: Create product without auth
echo "Test 16: POST /products - No auth (should fail)"
PRODUCT_DATA="{\"name\":\"Unauthorized Product\",\"description\":\"Should fail\",\"price\":49.99,\"store_id\":1}"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H 'Content-Type: application/json' -d "$PRODUCT_DATA" "$BASE_URL/products"
echo ""

# ===== SEARCH TESTS =====
echo "===== SEARCH TESTS ====="

# Test 17: Search
echo "Test 17: GET /search?q=test - Search products"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/search?q=test"
echo ""

# Test 18: Search with empty query
echo "Test 18: GET /search - Empty search"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/search"
echo ""

# ===== CHAT TESTS =====
echo "===== CHAT TESTS ====="

# Test 19: Get conversations
echo "Test 19: GET /chats/conversations - List conversations"
if [ ! -z "$LOGIN_TOKEN" ]; then
    curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H "Authorization: Bearer $LOGIN_TOKEN" -H 'Content-Type: application/json' "$BASE_URL/chats/conversations"
else
    echo "No token available"
fi
echo ""

# Test 20: Get conversations without auth
echo "Test 20: GET /chats/conversations - No auth (should fail)"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/chats/conversations"
echo ""

# Test 21: Send message to conversation (needs valid conversation ID)
echo "Test 21: POST /chats/conversations/1/messages - Send message"
if [ ! -z "$LOGIN_TOKEN" ]; then
    MESSAGE_DATA="{\"content\":\"Test message\",\"type\":\"text\"}"
    curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H "Authorization: Bearer $LOGIN_TOKEN" -H 'Content-Type: application/json' -d "$MESSAGE_DATA" "$BASE_URL/chats/conversations/1/messages"
else
    echo "No token available"
fi
echo ""

# ===== NOTIFICATION TESTS =====
echo "===== NOTIFICATION TESTS ====="

# Test 22: Register push token
echo "Test 22: POST /notifications/register-token - Register push token"
if [ ! -z "$LOGIN_TOKEN" ]; then
    TOKEN_DATA="{\"token\":\"device_token_12345\",\"platform\":\"ios\"}"
    curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H "Authorization: Bearer $LOGIN_TOKEN" -H 'Content-Type: application/json' -d "$TOKEN_DATA" "$BASE_URL/notifications/register-token"
else
    echo "No token available"
fi
echo ""

# Test 23: Register push token without auth
echo "Test 23: POST /notifications/register-token - No auth (should fail)"
TOKEN_DATA="{\"token\":\"device_token_12345\",\"platform\":\"ios\"}"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X POST -H 'Content-Type: application/json' -d "$TOKEN_DATA" "$BASE_URL/notifications/register-token"
echo ""

# ===== ADMIN TESTS =====
echo "===== ADMIN TESTS ====="

# Test 24: Admin overview (should fail without admin role)
echo "Test 24: GET /admin - Admin overview (regular user)"
if [ ! -z "$LOGIN_TOKEN" ]; then
    curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H "Authorization: Bearer $LOGIN_TOKEN" -H 'Content-Type: application/json' "$BASE_URL/admin"
else
    echo "No token available"
fi
echo ""

# Test 25: Admin overview without auth
echo "Test 25: GET /admin - No auth (should fail)"
curl -s -w '\nStatus: %{http_code}\nTime: %{time_total}s\n' -X GET -H 'Content-Type: application/json' "$BASE_URL/admin"
echo ""

echo "=========================================="
echo "TEST SUITE COMPLETED"
echo "=========================================="
