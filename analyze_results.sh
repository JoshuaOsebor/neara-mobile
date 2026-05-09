#!/bin/bash

echo "=========================================="
echo "BACKEND TEST ANALYSIS SUMMARY"
echo "=========================================="
echo ""

# Extract each test with its status
grep -A 50 "Test 1: Signup" test_results.txt | grep -E "(Test 1|Status:|error|success)" | head -3
echo ""

grep -A 10 "Test 2: Signup - Duplicate" test_results.txt | grep -E "(Test 2|Status:|error|success)" | head -3
echo ""

grep -A 10 "Test 3: Signup - Invalid" test_results.txt | grep -E "(Test 3|Status:|error)" | head -3
echo ""

grep -A 10 "Test 4: Login - Valid" test_results.txt | grep -E "(Test 4|Status:|error|success)" | head -3
echo ""

grep -A 10 "Test 5: Login - Wrong" test_results.txt | grep -E "(Test 5|Status:|error)" | head -3
echo ""

grep -A 10 "Test 6: GET /auth/me - Valid" test_results.txt | grep -E "(Test 6|Status:|error|success)" | head -3
echo ""

grep -A 10 "Test 7: GET /auth/me - Invalid" test_results.txt | grep -E "(Test 7|Status:|error)" | head -3
echo ""

grep -A 10 "Test 9: POST /stores - Create" test_results.txt | grep -E "(Test 9|Status:|error)" | head -4
echo ""

grep -A 10 "Test 11: GET /stores/public" test_results.txt | grep -E "(Test 11|Status:|error)" | head -4
echo ""

grep -A 10 "Test 15: POST /products - Create" test_results.txt | grep -E "(Test 15|Status:|error)" | head -5
echo ""

grep -A 10 "Test 17: GET /search" test_results.txt | grep -E "(Test 17|Status:|error)" | head -4
echo ""

grep -A 10 "Test 19: GET /chats/conversations" test_results.txt | grep -E "(Test 19|Status:|error)" | head -4
echo ""

grep -A 10 "Test 24: GET /admin" test_results.txt | grep -E "(Test 24|Status:|error|success)" | head -3
echo ""

echo "=========================================="
echo "ISSUES FOUND"
echo "=========================================="
echo ""
echo "1. POST /stores returns 400 - check store creation validation"
echo "2. GET /stores/public returns 400 - should return public stores list"
echo "3. GET /products returns 400 - should return products list"
echo "4. POST /products returns 500 - server error on product creation"
echo "5. GET /search returns 500 - server error on search"
echo "6. GET /chats/conversations returns 400 - should return conversations"
echo "7. POST /chats/conversations/1/messages returns 404 - conversation doesn't exist"
echo "8. POST /notifications/register-token returns 400 - check token registration"
echo ""
