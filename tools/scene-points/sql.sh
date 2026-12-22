#!/bin/bash
# Run SQL on the RiddleVerse Supabase project via the Management API. usage: sql.sh <file.sql>  (JSON rows on stdout)
PAT=$(security find-generic-password -s SUPABASE_PAT -w 2>/dev/null) || { echo "no SUPABASE_PAT" >&2; exit 1; }
python3 -c 'import json,sys; print(json.dumps({"query": open(sys.argv[1]).read()}))' "$1" 2>/dev/null |
curl -sS -X POST "https://api.supabase.com/v1/projects/uujjodxicvifmiwlimob/database/query" -H "Authorization: Bearer $PAT" -H "Content-Type: application/json" --data-binary @-
