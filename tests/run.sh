#!/bin/bash
# Logiikan testit (node --test, ei riippuvuuksia).
set -euo pipefail
cd "$(dirname "$0")/.."
node --test 'tests/*.test.js'
