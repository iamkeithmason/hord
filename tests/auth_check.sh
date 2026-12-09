#!/usr/bin/env bash
# Auth checks against the live functions (R5). No secrets needed: these are the refusals.
# The 403 for another account and the OAuth path are checked by hand in session 2.
set -u
BASE="${HORD_BASE:-https://hhfjfbuiuhhdhwhfwlpv.supabase.co/functions/v1}"
fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: got $2, want $3"; fail=1; fi; }

code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/hord-mcp" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
check "MCP without a token is refused" "$code" 401
hdr=$(curl -s -D - -o /dev/null -X POST "$BASE/hord-mcp" -d '{}' | tr -d '\r' | grep -i '^www-authenticate:')
case "$hdr" in *resource_metadata=*hord-mcp/.well-known/oauth-protected-resource*) echo "PASS 401 points to resource metadata";; *) echo "FAIL 401 points to resource metadata: $hdr"; fail=1;; esac
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/hord-mcp" -H 'authorization: Bearer not-a-real-token' -d '{}')
check "MCP with a wrong token is refused" "$code" 401
meta=$(curl -s "$BASE/hord-mcp/.well-known/oauth-protected-resource")
case "$meta" in *'"resource_name":"Hord"'*auth/v1*|*auth/v1*'"resource_name":"Hord"'*) echo "PASS resource metadata names Supabase Auth";; *) echo "FAIL resource metadata: $meta"; fail=1;; esac
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/hord-api" -H 'content-type: application/json' -d '{"action":"collections"}')
check "API without sign-in is refused" "$code" 401
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/hord-api" -H 'x-hord-token: wrong' -d '{"action":"collections"}')
check "API with a wrong invoke token is refused" "$code" 401
exit $fail
