#!/bin/bash

BASE_URL="http://192.168.100.69:5051"

echo "================================================================================
DETAILED ENDPOINT TESTING - VERSION 2
================================================================================"

# First, let's try to login with an existing user
echo -e "\n\n>>> STEP 1: Attempting to get auth token..."

# Try login endpoint first
LOGIN_RESPONSE=$(curl -s -X POST "$BASE_URL/auth/login" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "test@example.com",
    "password": "password123"
  }')

echo "Login Response:"
echo "$LOGIN_RESPONSE" | jq . 2>/dev/null || echo "$LOGIN_RESPONSE"

TEST_TOKEN=$(echo "$LOGIN_RESPONSE" | jq -r '.token // .data.token // empty' 2>/dev/null)

if [ -z "$TEST_TOKEN" ] || [ "$TEST_TOKEN" == "null" ]; then
  echo -e "\nLogin failed, trying signup..."
  SIGNUP_EMAIL="test_user_$(date +%s)@test.com"
  SIGNUP_RESPONSE=$(curl -s -X POST "$BASE_URL/auth/signup" \
    -H "Content-Type: application/json" \
    -d '{
      "email": "'$SIGNUP_EMAIL'",
      "password": "TestPass123!",
      "fullName": "Test User"
    }')

  echo "Signup Response:"
  echo "$SIGNUP_RESPONSE" | jq . 2>/dev/null || echo "$SIGNUP_RESPONSE"
  
  TEST_TOKEN=$(echo "$SIGNUP_RESPONSE" | jq -r '.token // .data.token // empty' 2>/dev/null)
fi

echo "Extracted Token: $TEST_TOKEN"

# If still no token, use empty for testing error messages
if [ -z "$TEST_TOKEN" ] || [ "$TEST_TOKEN" == "null" ]; then
  TEST_TOKEN=""
fi

echo -e "\n\n================================================================================
TEST 1: POST /stores - Create Store with Auth
================================================================================"

echo "Request:"
echo "POST $BASE_URL/stores"
echo "Headers:"
if [ -z "$TEST_TOKEN" ]; then
  echo "  Content-Type: application/json"
  echo "  (NO Authorization header - testing auth requirement)"
else
  echo "  Authorization: Bearer $TEST_TOKEN"
  echo "  Content-Type: application/json"
fi
echo ""
STORE_BODY='{
  "store_name": "Test Store",
  "category": "Electronics",
  "address": "123 Main St",
  "latitude": 6.5,
  "longitude": 3.5
}'
echo "Body:"
echo "$STORE_BODY" | jq .

if [ -z "$TEST_TOKEN" ]; then
  STORE_RESPONSE=$(curl -s -X POST "$BASE_URL/stores" \
    -H "Content-Type: application/json" \
    -d "$STORE_BODY")
else
  STORE_RESPONSE=$(curl -s -X POST "$BASE_URL/stores" \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $TEST_TOKEN" \
    -d "$STORE_BODY")
fi

echo ""
echo "Response:"
echo "$STORE_RESPONSE" | jq . 2>/dev/null || echo "$STORE_RESPONSE"

STORE_ID=$(echo "$STORE_RESPONSE" | jq -r '.store_id // .data.store_id // .id // empty' 2>/dev/null)
echo "Store ID extracted: $STORE_ID"

echo -e "\n\n================================================================================
TEST 2: GET /stores - List Stores with lat/lng parameters
================================================================================"

echo "Request:"
echo "GET $BASE_URL/stores?lat=6.5&lng=3.5"
if [ ! -z "$TEST_TOKEN" ]; then
  echo "Headers: Authorization: Bearer $TEST_TOKEN"
fi

GET_STORES_RESPONSE=$(curl -s -X GET "$BASE_URL/stores?lat=6.5&lng=3.5" \
  ${TEST_TOKEN:+-H "Authorization: Bearer $TEST_TOKEN"})

echo ""
echo "Response:"
echo "$GET_STORES_RESPONSE" | jq . 2>/dev/null || echo "$GET_STORES_RESPONSE"

FIRST_STORE_ID=$(echo "$GET_STORES_RESPONSE" | jq -r '.[0].id // .data[0].id // .stores[0].id // .id // empty' 2>/dev/null | head -1)
if [ -z "$FIRST_STORE_ID" ]; then
  FIRST_STORE_ID="1"
fi
echo "Using Store ID for next test: $FIRST_STORE_ID"

echo -e "\n\n================================================================================
TEST 3: GET /stores/:id - Get Specific Store
================================================================================"

echo "Request:"
echo "GET $BASE_URL/stores/$FIRST_STORE_ID"
if [ ! -z "$TEST_TOKEN" ]; then
  echo "Headers: Authorization: Bearer $TEST_TOKEN"
fi

GET_STORE_ID_RESPONSE=$(curl -s -X GET "$BASE_URL/stores/$FIRST_STORE_ID" \
  ${TEST_TOKEN:+-H "Authorization: Bearer $TEST_TOKEN"})

echo ""
echo "Response:"
echo "$GET_STORE_ID_RESPONSE" | jq . 2>/dev/null || echo "$GET_STORE_ID_RESPONSE"

echo -e "\n\n================================================================================
TEST 4: POST /products - Create Product
================================================================================"

echo "Request:"
echo "POST $BASE_URL/products"
if [ ! -z "$TEST_TOKEN" ]; then
  echo "Headers: Authorization: Bearer $TEST_TOKEN"
fi
echo "Content-Type: application/json"
echo ""
PRODUCT_BODY='{
  "store_id": "'$FIRST_STORE_ID'",
  "name": "Test Product",
  "description": "A test product",
  "price": 99.99,
  "category": "Electronics",
  "stock_quantity": 10
}'
echo "Body:"
echo "$PRODUCT_BODY" | jq .

if [ -z "$TEST_TOKEN" ]; then
  PRODUCT_RESPONSE=$(curl -s -X POST "$BASE_URL/products" \
    -H "Content-Type: application/json" \
    -d "$PRODUCT_BODY")
else
  PRODUCT_RESPONSE=$(curl -s -X POST "$BASE_URL/products" \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $TEST_TOKEN" \
    -d "$PRODUCT_BODY")
fi

echo ""
echo "Response:"
echo "$PRODUCT_RESPONSE" | jq . 2>/dev/null || echo "$PRODUCT_RESPONSE"

echo -e "\n\n================================================================================
TEST 5: GET /search?q=test - Search with Query
================================================================================"

echo "Request:"
echo "GET $BASE_URL/search?q=test"
if [ ! -z "$TEST_TOKEN" ]; then
  echo "Headers: Authorization: Bearer $TEST_TOKEN"
fi

SEARCH_RESPONSE=$(curl -s -X GET "$BASE_URL/search?q=test" \
  ${TEST_TOKEN:+-H "Authorization: Bearer $TEST_TOKEN"})

echo ""
echo "Response:"
echo "$SEARCH_RESPONSE" | jq . 2>/dev/null || echo "$SEARCH_RESPONSE"

echo -e "\n\n================================================================================
TEST 6: GET /chats/conversations - List Conversations
================================================================================"

echo "Request:"
echo "GET $BASE_URL/chats/conversations"
if [ ! -z "$TEST_TOKEN" ]; then
  echo "Headers: Authorization: Bearer $TEST_TOKEN"
else
  echo "Headers: (NO Authorization - testing auth requirement)"
fi

CHAT_RESPONSE=$(curl -s -X GET "$BASE_URL/chats/conversations" \
  ${TEST_TOKEN:+-H "Authorization: Bearer $TEST_TOKEN"})

echo ""
echo "Response:"
echo "$CHAT_RESPONSE" | jq . 2>/dev/null || echo "$CHAT_RESPONSE"

echo -e "\n\n================================================================================
TEST 7: POST /notifications/register-token - Register Token
================================================================================"

echo "Request:"
echo "POST $BASE_URL/notifications/register-token"
if [ ! -z "$TEST_TOKEN" ]; then
  echo "Headers: Authorization: Bearer $TEST_TOKEN"
fi
echo "Content-Type: application/json"
echo ""
NOTIFY_BODY='{
  "token": "test_fcm_token_123456789",
  "platform": "ios",
  "device_id": "device_test_123"
}'
echo "Body:"
echo "$NOTIFY_BODY" | jq .

if [ -z "$TEST_TOKEN" ]; then
  NOTIFY_RESPONSE=$(curl -s -X POST "$BASE_URL/notifications/register-token" \
    -H "Content-Type: application/json" \
    -d "$NOTIFY_BODY")
else
  NOTIFY_RESPONSE=$(curl -s -X POST "$BASE_URL/notifications/register-token" \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $TEST_TOKEN" \
    -d "$NOTIFY_BODY")
fi

echo ""
echo "Response:"
echo "$NOTIFY_RESPONSE" | jq . 2>/dev/null || echo "$NOTIFY_RESPONSE"

echo -e "\n\n================================================================================"
echo "END OF TESTS"
echo "================================================================================"
