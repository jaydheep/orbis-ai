import json
import os
from collections import defaultdict

import httpx

URL = (os.getenv("UPSTASH_REDIS_REST_URL") or os.getenv("KV_REST_API_URL") or "").rstrip("/")
TOKEN = os.getenv("UPSTASH_REDIS_REST_TOKEN") or os.getenv("KV_REST_API_TOKEN") or ""


class Store:
    """Tiny key-value layer. With an Upstash/Vercel KV Redis connected it is persistent (analytics, settings, error log survive restarts);
    without it everything lives in memory and resets whenever the serverless instance restarts."""

    def __init__(self):
        self.persistent = bool(URL and TOKEN)
        self.error = None
        self.hash = defaultdict(lambda: defaultdict(int))
        self.uv = defaultdict(set)
        self.lists = defaultdict(list)
        self.kv = {}

    async def _pipe(self, cmds):
        async with httpx.AsyncClient(timeout=3) as c:
            r = await c.post(URL + "/pipeline", headers={"Authorization": "Bearer " + TOKEN}, json=cmds)
            r.raise_for_status()
            return [x.get("result") for x in r.json()]

    def _mem(self, cmds):
        out = []
        for c in cmds:
            op = c[0]
            if op == "HINCRBY":
                self.hash[c[1]][c[2]] += int(c[3]); out.append(self.hash[c[1]][c[2]])
            elif op == "HGETALL":
                out.append([x for kv in self.hash.get(c[1], {}).items() for x in kv])
            elif op == "PFADD":
                self.uv[c[1]].add(c[2]); out.append(1)
            elif op == "PFCOUNT":
                out.append(len(self.uv.get(c[1], ())))
            elif op == "LPUSH":
                self.lists[c[1]].insert(0, c[2]); out.append(len(self.lists[c[1]]))
            elif op == "LTRIM":
                del self.lists[c[1]][int(c[3]) + 1:]; out.append("OK")
            elif op == "LRANGE":
                out.append(self.lists[c[1]][int(c[2]): int(c[3]) + 1])
            elif op == "GET":
                out.append(self.kv.get(c[1]))
            elif op == "SET":
                self.kv[c[1]] = c[2]; out.append("OK")
            else:
                out.append(1)  # EXPIRE and anything else: nothing to do in memory
        return out

    async def run(self, cmds):
        if self.persistent:
            try:
                r = await self._pipe(cmds)
                self.error = None
                return r
            except Exception as e:  # noqa: BLE001
                self.error = str(e)[:150]
        return self._mem(cmds)

    async def track(self, d, path, status, ms, client):
        ttl = 9 * 86400
        cmds = [["HINCRBY", f"st:{d}:req", path, 1], ["HINCRBY", f"st:{d}:ms", path + "|sum", ms], ["HINCRBY", f"st:{d}:ms", path + "|n", 1]]
        if status >= 500:
            cmds.append(["HINCRBY", f"st:{d}:err", path, 1])
        if client:
            cmds.append(["PFADD", f"st:{d}:uv", client])
        cmds += [["EXPIRE", f"st:{d}:{k}", ttl] for k in ("req", "ms", "err", "uv")]
        await self.run(cmds)

    async def gem(self, d, path, outcome):
        await self.run([["HINCRBY", f"st:{d}:gem", "total", 1], ["HINCRBY", f"st:{d}:gem", outcome, 1], ["HINCRBY", f"st:{d}:gem", "p:" + path, 1],
                        ["EXPIRE", f"st:{d}:gem", 9 * 86400]])

    async def log_error(self, entry):
        await self.run([["LPUSH", "log:err", json.dumps(entry)], ["LTRIM", "log:err", 0, 99]])

    async def errors(self, n=40):
        r = (await self.run([["LRANGE", "log:err", 0, n - 1]]))[0] or []
        out = []
        for x in r:
            try:
                out.append(json.loads(x))
            except ValueError:
                pass
        return out

    async def days(self, dates):
        cmds = []
        for d in dates:
            cmds += [["HGETALL", f"st:{d}:req"], ["HGETALL", f"st:{d}:err"], ["HGETALL", f"st:{d}:ms"], ["HGETALL", f"st:{d}:gem"], ["PFCOUNT", f"st:{d}:uv"]]
        res = await self.run(cmds)

        def h(v):
            if isinstance(v, dict):
                return {k: int(x) for k, x in v.items()}
            v = v or []
            return {v[i]: int(v[i + 1]) for i in range(0, len(v) - 1, 2)}

        return [{"date": d, "req": h(res[i * 5]), "err": h(res[i * 5 + 1]), "ms": h(res[i * 5 + 2]), "gem": h(res[i * 5 + 3]), "uv": int(res[i * 5 + 4] or 0)} for i, d in enumerate(dates)]

    async def get_cfg(self):
        v = (await self.run([["GET", "cfg"]]))[0]
        try:
            return json.loads(v) if v else None
        except ValueError:
            return None

    async def set_cfg(self, cfg):
        await self.run([["SET", "cfg", json.dumps(cfg)]])
