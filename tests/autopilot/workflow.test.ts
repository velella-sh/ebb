import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

test("trusted entrypoint closes only the newer outsider issue and links the original database ID", () => {
  const dir = mkdtempSync(join(tmpdir(), "ebb-autopilot-"));
  try {
    const entry = pathToFileURL(resolve("dist/tools/autopilot/index.js")).href;
    writeFileSync(join(dir, "event.json"), JSON.stringify({ issue: { number: 12 } }));
    const output = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
 const item={number:12,state:"open",user:{type:"User"},author_association:"NONE",body:"Rule ID: foo.bar",labels:[]};
 const older={...item,number:7,id:12345};
 const writes=[];
 globalThis.fetch=async(url,init)=>{
 const path=new URL(url).pathname.split("/ebb/")[1];
 if(init.method!=="GET"){
 writes.push([path,init.method,JSON.parse(init.body)]);
 return Response.json({id:55});
 }
 if(path.endsWith("/comments"))return Response.json([]);
 if(path==="issues")return Response.json([item,older]);
 if(path==="issues/7")return Response.json(older);
 if(path==="issues/12")return Response.json(item);
 if(path==="issues/2338"||path==="issues/2370")return Response.json({state:"open",body:"ebb-roadmap:0.2.6:"});
 throw Error("unexpected request "+path);
 };
 await import(${JSON.stringify(entry)});
 console.log(JSON.stringify(writes));
 `,
      ],
      { cwd: dir, encoding: "utf8", env: { GITHUB_EVENT_PATH: "event.json" } },
    );
    const writes = JSON.parse(output);
    assert.deepEqual(
      writes.slice(2).map((w: string[]) => w[0]),
      ["issues/2338/comments", "issues/2370/comments"],
    );
    assert.match(writes[3][2].body, /issues\/12#issuecomment-55/);
    assert.equal(writes[0][0], "issues/12/comments");
    assert.match(writes[0][2].body, /#7/);
    assert.deepEqual(writes[1], [
      "issues/12",
      "PATCH",
      { state: "closed", state_reason: "duplicate", duplicate_issue_id: 12345 },
    ]);
    assert.equal(JSON.parse(readFileSync(join(dir, "counts.json"), "utf8")).duplicates, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
