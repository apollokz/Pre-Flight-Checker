# Gnosis Safe Pre-Flight Checker (Telegram Bot)

**Never fear a "fat-finger" error again.**

This bot is your personal security layer for managing a DAO treasury with Gnosis Safe. Before you sign a transaction, check it against your own custom ruleset (your "Constitution") to prevent costly mistakes.

## How to Get Started in 3 Simple Steps

### Step 1: Start the Bot & Add Your Gnosis Safe

1.  Find our bot on Telegram: **[@PreFlightChecker_bot](https://t.me/PreFlightChecker_bot)**
2.  Hit the "Start" button.
3.  Send the command to link your wallet:
    ```
    /add_safe 0x...your_safe_address...
    ```

### Step 2: Set Your Rules (The "Constitution")

1.  On your computer, create a `constitution.json` file with your rules. Here is a simple example that blocks any transaction with a value greater than 1500 (wei/gwei/etc.):
    ```json
    {
      "rules": [
        {
          "name": "Block large value transfers",
          "conditions": {
            "balance": { "lte": 1500 }
          },
          "effect": "approve"
        }
      ]
    }
    ```
2.  Tell the bot you want to update the rules for your safe by sending the command:
    ```
    /update_constitution 0x...your_safe_address...
    ```
3.  When the bot asks, attach and send your `constitution.json` file.

### Step 3: Check Your Transactions!

1.  Prepare a transaction in your Gnosis Safe interface as you normally would.
2.  Before signing, copy the transaction details (`to`, `value`, `data`).
3.  Send them to the bot in a single command for a pre-flight check:
    ```
    /check to:0x... value:1000 data:0x...
    ```
4.  The bot will instantly reply, telling you if the transaction complies with your Constitution: `✅ CHECK PASSED...` or `❌ DENIED...`.

**You're protected.**
