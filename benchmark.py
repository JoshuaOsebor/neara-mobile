import requests
import time

endpoints = [
    "/health",
    "/stores",
    "/search?q=rice",
    "/stores/1",
    "/stores/1/full"
]
base_url = "http://192.168.100.69:5051"

for endpoint in endpoints:
    url = f"{base_url}{endpoint}"
    latencies = []
    status_codes = []
    errors = []
    
    for _ in range(5):
        try:
            start = time.perf_counter()
            response = requests.get(url, timeout=5)
            end = time.perf_counter()
            latencies.append((end - start) * 1000)
            status_codes.append(response.status_code)
            if response.status_code != 200:
                errors.append(response.text[:100])
        except Exception as e:
            errors.append(str(e))
            status_codes.append("ERR")
    
    if latencies:
        avg_lat = sum(latencies) / len(latencies)
        min_lat = min(latencies)
        max_lat = max(latencies)
        print(f"Endpoint: {endpoint}")
        print(f"  Status Codes: {set(status_codes)}")
        print(f"  Latency (ms): min={min_lat:.2f}, avg={avg_lat:.2f}, max={max_lat:.2f}")
        if errors:
            print(f"  Errors/Non-200 snippets: {errors[:1]}")
    else:
        print(f"Endpoint: {endpoint} - Failed to connect")
