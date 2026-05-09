#!/bin/bash

BASE_URL="http://192.168.100.69:5051"

echo "================================================================================
DETAILED ENDPOINT TESTING
================================================================================"

# First, create a test user and get a token
echo -e "\n\n>>> STEP 1: Creating test user for auth token..."
SIGNUP_RESPONSE=$(curl -s -X POST "$BASE_URL/auth/signup" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "test.'$(date +%s)'@test.com",
    "password": "TestPassword123!",
    "full_name": "Test User"
  }')

echo "Signup Response:"
echo "$SIGNUP_RESPONSE" | jq .

TEST_TOKEN=$(echo "$SIGNUP_RESPONSE" | jq -r '.token // .data.token // empty')
echo "Extracted Token: $TEST_TOKEN"

if [ -z "$TEST_TOKEN" ] || [ "$TEST_TOKEN" == "null" ]; then
  echo "Failed to get token, using fallback..."
  # Try login with a known test user
  LOGIN_RESPONSE=$(curl -s -X POST "$BASE_URL/auth/signup" \
    -H "Content-Type: application/json" \
    -d '{
      "email": "admin@test.com",
      "password": "Admin123!",
      "full_name": "Admin"
    }')
  TEST_TOKEN=$(echo "$LOGIN_RESPONSE" | jq -r '.token // .data.token // empty')
fi

echo "Using Token: $TEST_TOKEN"

echo -e "\n\n================================================================================
TEST 1: POST /stores - Create Store with Auth
================================================================================"

echo "Request:"
echo "POST $BASE_URL/stores"
echo "Headers: Authorization: Bearer $TEST_TOKEN"
echo "Content-Type: application/json"
echo ""
STORE_BODY='{
  "store_name": "Test Store",
  "category": "Electronics",
  "address": "123 Main St",
  "latitude": 6.5,
  "longitude": 3.5
}'
echo "Body: $STORE_BODY"

STORE_RESPONSE=$(curl -s -X POST "$BASE_URL/stores" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TEST_TOKEN" \
  -d "$STORE_BODY")

echo ""
echo "Response:"
echo "$STORE_RESPONSE" | jq .

STORE_ID=$(echo "$STORE_RESPONSE" | jq -r '.store_id // .data.store_id // .id // empty')
echo "Store ID: $STORE_ID"

echo -e "\n\n================================================================================
TEST 2: GET /stores - List Stores with lat/lng parameters
================================================================================"

echo "Request:"
echo "GET $BASE_URL/stores?lat=6.5&lng=3.5"
echo "Headers: Authorization: Bearer $TEST_TOKEN"

GET_STORES_RESPONSE=$(curl -s -X GET "$BASE_URL/stores?lat=6.5&lng=3.5" \
  -H "Authorization: Bearer $TEST_TOKEN")

echo ""
echo "Response:"
echo "$GET_STORES_RESPONSE" | jq .

# Extract first store ID if available
FIRST_STORE_ID=$(echo "$GET_STORES_RESPONSE" | jq -r '.[0].id // .data[0].id // .stores[0].id // empty' 2>/dev/null | head -1)
if [ -z "$FIRST_STORE_ID" ]; then
  FIRST_STORE_ID="1"
fi
echo "Using Store ID for next test: $FIRST_STORE_ID"

echo -e "\n\n================================================================================
TEST 3: GET /stores/:id - Get Specific Store
================================================================================"

echo "Request:"
echo "GET $BASE_URL/stores/$FIRST_STORE_ID"
echo "Headers: Authorization: Bearer $TEST_TOKEN"

GET_STORE_ID_RESPONSE=$(curl -s -X GET "$BASE_URL/stores/$FIRST_STORE_ID" \
  -H "Authorization: Bearer $TEST_TOKEN")

echo ""
echo "Response:"
echo "$GET_STORE_ID_RESPONSE" | jq .

echo -e "\n\n================================================================================
TEST 4: POST /products - Create Product
================================================================================"

echo "Request:"
echo "POST $BASE_URL/products"
echo "Headers: Authorization: Bearer $TEST_TOKEN"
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
echo "Body: $PRODUCT_BODY"

PRODUCT_RESPONSE=$(curl -s -X POST "$BASE_URL/products" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TEST_TOKEN" \
  -d "$PRODUCT_BODY")

echo ""
echo "Response:"
echo "$PRODUCT_RESPONSE" | jq .

echo -e "\n\n================================================================================
TEST 5: GET /search?q=test - Search with Query
================================================================================"

echo "Request:"
echo "GET $BASE_URL/search?q=test"
echo "Headers: Authorization: Bearer $TEST_TOKEN"

SEARCH_RESPONSE=$(curl -s -X GET "$BASE_URL/search?q=test" \
  -H "Authorization: Bearer $TEST_TOKEN")

echo ""
echo "Response:"
echo "$SEARCH_RESPONSE" | jq .

echo -e "\n\n================================================================================
TEST 6: GET /chats/conversations - List Conversations
================================================================================"

echo "Request:"
echo "GET $BASE_URL/chats/conversations"
echo "Headers: Authorization: Bearer $TEST_TOKEN"

CHAT_RESPONSE=$(curl -s -X GET "$BASE_URL/chats/conversations" \
  -H "Authorization: Bearer $TEST_TOKEN")

echo ""
echo "Response:"
echo "$CHAT_RESPONSE" | jq .

echo -e "\n\n================================================================================
TEST 7: POST /notifications/register-token - Register Token
================================================================================"

echo "Request:"
echo "POST $BASE_URL/notifications/register-token"
echo "Headers: Authorization: Bearer $TEST_TOKEN"
echo "Content-Type: application/json"
echo ""
NOTIFY_BODY='{
  "token": "test_fcm_token_123456789",
  "platform": "ios",
  "device_id": "device_test_123"
}'
echo "Body: $NOTIFY_BODY"

NOTIFY_RESPONSE=$(curl -s -X POST "$BASE_URL/notifications/register-token" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TEST_TOKEN" \
  -d "$NOTIFY_BODY")

echo ""
echo "Response:"
echo "$NOTIFY_RESPONSE" | jq .

echo -e "\n\n================================================================================"
echo "END OF TESTS"
echo "================================================================================"
