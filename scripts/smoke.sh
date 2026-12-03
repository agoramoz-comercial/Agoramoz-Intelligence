#!/bin/bash
mkdir -p ${TMPDIR:-/tmp}/agz-smoke
# Usage: smoke.sh BASE [SHARE_TOKEN]
B=$1; J=${TMPDIR:-/tmp}/agz-smoke/jar; rm -f $J
[ -n "$2" ] && curl -s -c $J -o /dev/null "$B/?_vercel_share=$2"
c(){ curl -s -b $J -c $J "$@"; }
R=$RANDOM$RANDOM
E1="a$R@test.agoramoz.local"; E2="b$R@test.agoramoz.local"
s1=$(c -X POST $B/api/v1/auth/signup -H 'content-type: application/json' -d "{\"name\":\"Teste A\",\"email\":\"$E1\",\"company\":\"TESTE A $R\",\"password\":\"Segura123!\"}")
T1=$(echo "$s1" | jq -r .token); echo "signup A: $(echo $s1 | jq -c '.tenant.role // .error.code')"
s2=$(c -X POST $B/api/v1/auth/signup -H 'content-type: application/json' -d "{\"name\":\"Teste B\",\"email\":\"$E2\",\"company\":\"TESTE B $R\",\"password\":\"Segura123!\"}")
T2=$(echo "$s2" | jq -r .token)
echo "login A: $(c -o /dev/null -w '%{http_code}' -X POST $B/api/v1/auth/login -H 'content-type: application/json' -d "{\"email\":\"$E1\",\"password\":\"Segura123!\"}")"
echo "login wrong: $(c -o /dev/null -w '%{http_code}' -X POST $B/api/v1/auth/login -H 'content-type: application/json' -d "{\"email\":\"$E1\",\"password\":\"Errada999\"}")"
echo "me: $(c $B/api/v1/auth/me -H "authorization: Bearer $T1" | jq -c .user.email)"
P=$(c -X POST $B/api/v1/projects -H "authorization: Bearer $T1" -H 'content-type: application/json' -d '{"code":"SMOKE-1","name":"Smoke test"}' | jq -r .id); echo "project: $P"
printf '%%PDF-1.7\nsmoke r1\n%%%%EOF' > ${TMPDIR:-/tmp}/agz-smoke/a.pdf
D=$(c -X POST $B/api/v1/projects/$P/documents -H "authorization: Bearer $T1" -F code=DOC-1 -F title='Planta teste' -F file=@${TMPDIR:-/tmp}/agz-smoke/a.pdf | tee ${TMPDIR:-/tmp}/agz-smoke/up.json | jq -r .id); echo "upload: $(jq -c '{currentRevision,sha256} // .error' ${TMPDIR:-/tmp}/agz-smoke/up.json)"
c $B/api/v1/documents/$D/versions/1/download -H "authorization: Bearer $T1" -o ${TMPDIR:-/tmp}/agz-smoke/dl.pdf -D ${TMPDIR:-/tmp}/agz-smoke/h.txt
echo "download hash match: $([ "$(sha256sum < ${TMPDIR:-/tmp}/agz-smoke/dl.pdf | cut -c1-64)" = "$(jq -r .sha256 ${TMPDIR:-/tmp}/agz-smoke/up.json)" ] && echo yes || echo NO)"
echo "B reads A doc: $(c -o /dev/null -w '%{http_code}' $B/api/v1/documents/$D -H "authorization: Bearer $T2")"
echo "B download A: $(c -o /dev/null -w '%{http_code}' $B/api/v1/documents/$D/versions/1/download -H "authorization: Bearer $T2")"
echo "forged token: $(c -o /dev/null -w '%{http_code}' $B/api/v1/projects -H 'authorization: Bearer x.y')"
printf 'MZ\x90\x00fake' > ${TMPDIR:-/tmp}/agz-smoke/e.pdf
echo "exe as pdf: $(c -o /dev/null -w '%{http_code}' -X POST $B/api/v1/projects/$P/documents -H "authorization: Bearer $T1" -F code=DOC-X -F title='Mal' -F file=@${TMPDIR:-/tmp}/agz-smoke/e.pdf)"
echo "audit actions: $(c "$B/api/v1/audit?projectId=$P" -H "authorization: Bearer $T1" | jq -c '[.data[].action]|unique')"
