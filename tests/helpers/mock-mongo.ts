import { MongoServerError, ObjectId, type Db } from "mongodb";

type Doc = Record<string, any>;

function clone<T>(val: T): T {
  if (val === null || typeof val !== "object") return val;
  if (val instanceof ObjectId) return new ObjectId(val.toString()) as unknown as T;
  if (val instanceof Date) return new Date(val.getTime()) as unknown as T;
  if (Array.isArray(val)) return val.map((item) => clone(item)) as unknown as T;
  const out: Doc = {};
  for (const [k, v] of Object.entries(val as Doc)) {
    out[k] = clone(v);
  }
  return out as T;
}

function getByPath(obj: Doc, path: string): any {
  return path.split(".").reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

function setByPath(obj: Doc, path: string, value: unknown): void {
  const parts = path.split(".");
  let cur: Doc = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    if (cur[key] == null || typeof cur[key] !== "object") {
      cur[key] = {};
    }
    cur = cur[key] as Doc;
  }
  cur[parts[parts.length - 1]!] = value;
}

function matchesCondition(actual: any, cond: any): boolean {
  if (cond instanceof ObjectId) {
    return actual instanceof ObjectId
      ? actual.equals(cond)
      : String(actual) === cond.toString();
  }
  if (cond instanceof RegExp) {
    return typeof actual === "string" && cond.test(actual);
  }
  if (cond !== null && typeof cond === "object" && !Array.isArray(cond) && !(cond instanceof Date)) {
    for (const [op, opVal] of Object.entries(cond)) {
      if (op === "$ne") {
        if (actual instanceof ObjectId && opVal instanceof ObjectId) {
          if (actual.equals(opVal)) return false;
        } else if (actual === opVal) return false;
      } else if (op === "$gte") {
        if (!(actual >= (opVal as any))) return false;
      } else if (op === "$lte") {
        if (!(actual <= (opVal as any))) return false;
      } else if (op === "$gt") {
        if (!(actual > (opVal as any))) return false;
      } else if (op === "$lt") {
        if (!(actual < (opVal as any))) return false;
      } else if (op === "$in") {
        const list = opVal as any[];
        if (Array.isArray(actual)) {
          if (!actual.some((a) => list.includes(a))) return false;
        } else if (!list.some((v) => (v instanceof ObjectId && actual instanceof ObjectId ? v.equals(actual) : v === actual))) {
          return false;
        }
      } else if (op === "$nin") {
        const list = opVal as any[];
        if (list.includes(actual)) return false;
      } else if (op === "$regex") {
        const flags = typeof (cond as Doc).$options === "string" ? (cond as Doc).$options : "";
        const rx = new RegExp(String(opVal), flags);
        if (Array.isArray(actual)) {
          if (!actual.some((a) => typeof a === "string" && rx.test(a))) return false;
        } else if (typeof actual !== "string" || !rx.test(actual)) {
          return false;
        }
      } else if (op === "$options") {
        // handled with $regex
      }
    }
    return true;
  }

  if (Array.isArray(actual)) {
    return actual.some((item) => matchesCondition(item, cond));
  }
  if (actual instanceof ObjectId && typeof cond === "string") {
    return actual.toString() === cond;
  }
  return actual === cond;
}

function matchesFilter(doc: Doc, filter: Doc): boolean {
  if (!filter || Object.keys(filter).length === 0) return true;

  for (const [key, value] of Object.entries(filter)) {
    if (key === "$or") {
      const clauses = value as Doc[];
      if (!clauses.some((c) => matchesFilter(doc, c))) return false;
      continue;
    }
    if (key === "$and") {
      const clauses = value as Doc[];
      if (!clauses.every((c) => matchesFilter(doc, c))) return false;
      continue;
    }
    const actual = getByPath(doc, key);
    if (!matchesCondition(actual, value)) return false;
  }
  return true;
}

function sortDocs(docs: Doc[], sortSpec: Doc): Doc[] {
  const entries = Object.entries(sortSpec);
  if (entries.length === 0) return docs;
  return [...docs].sort((a, b) => {
    for (const [field, dir] of entries) {
      const av = getByPath(a, field);
      const bv = getByPath(b, field);
      if (av === bv) continue;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp = av < bv ? -1 : 1;
      return dir === -1 ? -cmp : cmp;
    }
    return 0;
  });
}

function evalExpr(doc: Doc, expr: any): any {
  if (typeof expr === "string" && expr.startsWith("$")) {
    return getByPath(doc, expr.slice(1));
  }
  if (expr && typeof expr === "object" && !Array.isArray(expr)) {
    if ("$ifNull" in expr) {
      const [first, fallback] = expr.$ifNull as [any, any];
      const v = evalExpr(doc, first);
      return v != null ? v : evalExpr(doc, fallback);
    }
    if ("$arrayElemAt" in expr) {
      const [arrExpr, idx] = expr.$arrayElemAt as [any, number];
      const arr = evalExpr(doc, arrExpr);
      return Array.isArray(arr) ? arr[idx] : undefined;
    }
    if ("$dateToString" in expr) {
      const { date } = expr.$dateToString as { format: string; date: any };
      const d = new Date(evalExpr(doc, date));
      return d.toISOString().slice(0, 7);
    }
  }
  return expr;
}

class InMemoryCollection {
  public docs: Doc[] = [];
  private name: string;
  private dbRef: InMemoryDb;

  constructor(name: string, dbRef: InMemoryDb) {
    this.name = name;
    this.dbRef = dbRef;
  }

  private assertUniqueConstraints(candidate: Doc, ignoreId?: any) {
    if (this.name === "categories") {
      if (
        this.docs.some(
          (d) => d.slug === candidate.slug && (!ignoreId || !d._id.equals(ignoreId))
        )
      ) {
        throw new MongoServerError({ message: "E11000 duplicate key error", code: 11000 });
      }
    }
    if (this.name === "bookings") {
      if (
        this.docs.some(
          (d) =>
            d.bookingCode === candidate.bookingCode &&
            (!ignoreId || !d._id.equals(ignoreId))
        )
      ) {
        throw new MongoServerError({ message: "E11000 duplicate key error", code: 11000 });
      }
    }
    if (this.name === "payments") {
      if (
        this.docs.some(
          (d) =>
            d.tranId === candidate.tranId && (!ignoreId || !d._id.equals(ignoreId))
        )
      ) {
        throw new MongoServerError({ message: "E11000 duplicate key error", code: 11000 });
      }
      // Enforce partial unique index: { bookingId: 1 } where status: "paid"
      if (
        candidate.status === "paid" &&
        this.docs.some(
          (d) =>
            d.status === "paid" &&
            String(d.bookingId) === String(candidate.bookingId) &&
            (!ignoreId || !d._id.equals(ignoreId))
        )
      ) {
        throw new MongoServerError({ message: "E11000 duplicate key error unique_paid_booking_payment", code: 11000 });
      }
    }
    if (this.name === "reviews") {
      if (
        this.docs.some(
          (d) =>
            String(d.bookingId) === String(candidate.bookingId) &&
            (!ignoreId || !d._id.equals(ignoreId))
        )
      ) {
        throw new MongoServerError({ message: "E11000 duplicate key error", code: 11000 });
      }
    }
  }

  async createIndex() {
    return "ok";
  }

  async findOne(filter: Doc = {}) {
    const found = this.docs.find((d) => matchesFilter(d, filter));
    return found ? clone(found) : null;
  }

  find(filter: Doc = {}) {
    let matched = this.docs.filter((d) => matchesFilter(d, filter)).map((d) => clone(d));
    const cursor = {
      sort(spec: Doc) {
        matched = sortDocs(matched, spec);
        return cursor;
      },
      skip(n: number) {
        matched = matched.slice(n);
        return cursor;
      },
      limit(n: number) {
        matched = matched.slice(0, n);
        return cursor;
      },
      async toArray() {
        return matched;
      },
    };
    return cursor;
  }

  async countDocuments(filter: Doc = {}) {
    return this.docs.filter((d) => matchesFilter(d, filter)).length;
  }

  async insertOne(doc: Doc) {
    const inserted = clone({ _id: doc._id ?? new ObjectId(), ...doc });
    this.assertUniqueConstraints(inserted);
    this.docs.push(inserted);
    return { insertedId: inserted._id, acknowledged: true };
  }

  async insertMany(docs: Doc[]) {
    for (const d of docs) {
      await this.insertOne(d);
    }
    return { insertedCount: docs.length, acknowledged: true };
  }

  async updateOne(filter: Doc, update: Doc) {
    const idx = this.docs.findIndex((d) => matchesFilter(d, filter));
    if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
    const candidate = clone(this.docs[idx]!);
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        setByPath(candidate, k, v);
      }
    }
    if (update.$push) {
      for (const [k, v] of Object.entries(update.$push)) {
        const cur = getByPath(candidate, k);
        const arr = Array.isArray(cur) ? cur : [];
        arr.push(v);
        setByPath(candidate, k, arr);
      }
    }
    this.assertUniqueConstraints(candidate, candidate._id);
    this.docs[idx] = candidate;
    return { matchedCount: 1, modifiedCount: 1 };
  }

  async updateMany(filter: Doc, update: Doc) {
    let modified = 0;
    for (let i = 0; i < this.docs.length; i++) {
      if (matchesFilter(this.docs[i]!, filter)) {
        const candidate = clone(this.docs[i]!);
        if (update.$set) {
          for (const [k, v] of Object.entries(update.$set)) {
            setByPath(candidate, k, v);
          }
        }
        this.docs[i] = candidate;
        modified++;
      }
    }
    return { matchedCount: modified, modifiedCount: modified };
  }

  async findOneAndUpdate(filter: Doc, update: Doc, options?: { returnDocument?: string }) {
    const idx = this.docs.findIndex((d) => matchesFilter(d, filter));
    if (idx === -1) return null;
    const before = clone(this.docs[idx]!);
    const candidate = clone(this.docs[idx]!);
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        setByPath(candidate, k, v);
      }
    }
    if (update.$push) {
      for (const [k, v] of Object.entries(update.$push)) {
        const cur = getByPath(candidate, k);
        const arr = Array.isArray(cur) ? cur : [];
        arr.push(v);
        setByPath(candidate, k, arr);
      }
    }
    this.assertUniqueConstraints(candidate, candidate._id);
    this.docs[idx] = candidate;
    return options?.returnDocument === "after" ? clone(candidate) : before;
  }

  async findOneAndDelete(filter: Doc) {
    const idx = this.docs.findIndex((d) => matchesFilter(d, filter));
    if (idx === -1) return null;
    const [removed] = this.docs.splice(idx, 1);
    return clone(removed);
  }

  async deleteOne(filter: Doc) {
    const idx = this.docs.findIndex((d) => matchesFilter(d, filter));
    if (idx === -1) return { deletedCount: 0 };
    this.docs.splice(idx, 1);
    return { deletedCount: 1 };
  }

  aggregate(pipeline: Doc[]) {
    const dbRef = this.dbRef;
    const initialDocs = this.docs.map((d) => clone(d));
    return {
      async toArray() {
        let rows: Doc[] = initialDocs;
        for (const stage of pipeline) {
          if (stage.$match) {
            rows = rows.filter((d) => matchesFilter(d, stage.$match));
          } else if (stage.$sort) {
            rows = sortDocs(rows, stage.$sort);
          } else if (stage.$skip !== undefined) {
            rows = rows.slice(stage.$skip);
          } else if (stage.$limit !== undefined) {
            rows = rows.slice(0, stage.$limit);
          } else if (stage.$lookup) {
            const { from, localField, foreignField, as } = stage.$lookup;
            const targetDocs = dbRef.collection(from).docs;
            rows = rows.map((row) => {
              const lv = getByPath(row, localField);
              const joined = targetDocs.filter((td) =>
                matchesCondition(getByPath(td, foreignField), lv)
              );
              return { ...row, [as]: joined.map((j) => clone(j)) };
            });
          } else if (stage.$addFields) {
            rows = rows.map((row) => {
              const next = { ...row };
              for (const [field, expr] of Object.entries(stage.$addFields)) {
                next[field] = evalExpr(row, expr);
              }
              return next;
            });
          } else if (stage.$project) {
            rows = rows.map((row) => {
              const next = { ...row };
              for (const [field, val] of Object.entries(stage.$project)) {
                if (val === 0) delete next[field];
              }
              return next;
            });
          } else if (stage.$group) {
            const groups = new Map<string, { _id: any; items: Doc[] }>();
            for (const row of rows) {
              const keyVal = stage.$group._id === null ? null : evalExpr(row, stage.$group._id);
              const mapKey = keyVal === null ? "__null__" : String(keyVal);
              if (!groups.has(mapKey)) {
                groups.set(mapKey, { _id: keyVal, items: [] });
              }
              groups.get(mapKey)!.items.push(row);
            }
            rows = Array.from(groups.values()).map(({ _id, items }) => {
              const out: Doc = { _id };
              for (const [field, acc] of Object.entries(stage.$group)) {
                if (field === "_id") continue;
                const opObj = acc as Doc;
                if ("$sum" in opObj) {
                  if (opObj.$sum === 1) {
                    out[field] = items.length;
                  } else {
                    out[field] = items.reduce(
                      (s, r) => s + Number(evalExpr(r, opObj.$sum) ?? 0),
                      0
                    );
                  }
                } else if ("$avg" in opObj) {
                  const sum = items.reduce(
                    (s, r) => s + Number(evalExpr(r, opObj.$avg) ?? 0),
                    0
                  );
                  out[field] = items.length > 0 ? sum / items.length : 0;
                } else if ("$first" in opObj) {
                  out[field] = items[0] ? evalExpr(items[0], opObj.$first) : undefined;
                }
              }
              return out;
            });
          }
        }
        return rows;
      },
    };
  }
}

export class InMemoryDb {
  private collectionsMap = new Map<string, InMemoryCollection>();

  collection(name: string): InMemoryCollection {
    if (!this.collectionsMap.has(name)) {
      this.collectionsMap.set(name, new InMemoryCollection(name, this));
    }
    return this.collectionsMap.get(name)!;
  }

  asMongoDb(): Db {
    return this as unknown as Db;
  }
}
