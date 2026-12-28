import json
import os
import time
from collections import defaultdict

import httpx

URL = (os.getenv("UPSTASH_REDIS_REST_URL") or os.getenv("KV_REST_API_URL") or "").rstrip("/")
TOKEN = os.getenv("UPSTASH_REDIS_REST_TOKEN") or os.getenv("KV_REST_API_TOKEN") or ""


class Store:
    """Tiny key-value layer. With an Upstash/Vercel KV Redis connected it is persistent (analytics, settings, subscribers and the error log
    survive restarts); without it everything lives in memory and resets whenever the serverless instance restarts."""

    def __init__(self):
        self.persistent = bool(URL and TOKEN)
        self.error = None
        self.hash = defaultdict(lambda: defaultdict(int))
        self.uv = defaultdict(set)
        self.sets = defaultdict(set)
        self.lists = defaultdict(list)
        self.kv = {}  # key -> (value, expires_at or None)

    async def _pipe(self, cmds):
        async with httpx.AsyncClient(timeout=3) as c:
            r = await c.post(URL + "/pipeline", headers={"Authorization": "Bearer " + TOKEN}, json=cmds)
            r.raise_for_status()
            return [x.get("result") for x in r.json()]

    def _alive(self, k):
        v = self.kv.get(k)
        if v and v[1] and v[1] < time.time():
            del self.kv[k]
            return None
        return v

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
                v = self._alive(c[1]); out.append(v[0] if v else None)
            elif op == "SET":
                args = [str(x).upper() if isinstance(x, str) else x for x in c[3:]]
                exp = time.time() + int(c[c.index("EX") + 1]) if "EX" in c else None
                if "NX" in args and self._alive(c[1]):
                    out.append(None)
                else:
                    self.kv[c[1]] = (c[2], exp); out.append("OK")
            elif op == "DEL":
                n = 0
                for k in c[1:]:
                    n += 1 if self.kv.pop(k, None) else 0
                out.append(n)
            elif op == "INCR":
                v = self._alive(c[1])
                n = int(v[0]) + 1 if v else 1
                self.kv[c[1]] = (str(n), v[1] if v else None); out.append(n)
            elif op == "EXPIRE":
                v = self._alive(c[1])
                if v:
                    self.kv[c[1]] = (v[0], time.time() + int(c[2]) if not v[1] else v[1])
                out.append(1)
            elif op == "SADD":
                self.sets[c[1]].update(c[2:]); out.append(len(c) - 2)
            elif op == "SMEMBERS":
                out.append(sorted(self.sets.get(c[1], ())))
            elif op == "SREM":
                for m in c[2:]:
                    self.sets[c[1]].discard(m)
                out.append(1)
            else:
                out.append(1)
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

    async def cmd(self, *args):
        return (await self.run([list(args)]))[0]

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
        v = await self.cmd("GET", "cfg")
        try:
            return json.loads(v) if v else None
        except ValueError:
            return None

    async def set_cfg(self, cfg):
        await self.cmd("SET", "cfg", json.dumps(cfg))
