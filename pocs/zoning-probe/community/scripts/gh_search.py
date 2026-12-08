import sys,json,subprocess
sys.stdout.reconfigure(encoding="utf-8")
kind=sys.argv[1]
for q in sys.argv[2:]:
    print("==",kind,q)
    if kind=="repos":
        cmd=["gh","search","repos",q,"--limit","12","--json","fullName,description,updatedAt,license,stargazersCount"]
    else:
        cmd=["gh","search","code",q,"--limit","12","--json","repository,path,url"]
    p=subprocess.run(cmd,capture_output=True,text=True,encoding="utf-8")
    try:
        for r in json.loads(p.stdout):
            if kind=="repos": print(r["fullName"],"|",r["stargazersCount"],"|",(r["description"] or "")[:110],"|",r["updatedAt"][:10],"|",(r.get("license") or {}).get("key"))
            else: print(r["repository"]["nameWithOwner"],"|",r["path"])
    except Exception as e: print("ERR",e,p.stderr[:200])
