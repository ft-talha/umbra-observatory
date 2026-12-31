# Umbra Testing Report

## Automated Unit Tests
- Command: npm.cmd test
- Result: 25/25 passed (0 failed, 748.94 ms)

## Weather Model Evaluation
- Model: logit-1 (trainingRows: 1080)
- Constant baseline (n=360): Brier = 0.2526
- Logistic regression (n=360): Brier = 0.1713

## Additional Checks
- rehearsal.cjs: NOT VERIFIED (401 Unauthorized)
- load.cjs: NOT VERIFIED (needs live auth)
- replay.cjs: NOT VERIFIED (needs exported journal JSON)
