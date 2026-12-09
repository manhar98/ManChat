
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  REQUIRED_FILES,
  checkRequiredFiles,
  checkClientOverride,
  evaluateGate,
  writeReport,
} = require(
  "../scripts/finalReleaseGate"
);

function fixture(t) {
  const root = fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      "manchat-release-"
    )
  );

  t.after(() => {
    fs.rmSync(root, {
      recursive: true,
      force: true,
    });
  });

  return root;
}

function createFile(
  root,
  file,
  content
) {
  const fullPath = path.join(
    root,
    file
  );

  fs.mkdirSync(
    path.dirname(fullPath),
    {
      recursive: true,
    }
  );

  fs.writeFileSync(
    fullPath,
    content,
    "utf8"
  );
}

// TEST 1

test(
  "final UI and mobile integration files are required",
  () => {
    assert.ok(
      REQUIRED_FILES.includes(
        "client/src/hooks/useAutomaticMatrix.js"
      )
    );

    assert.ok(
      REQUIRED_FILES.includes(
        "client/src/hooks/useMobileChatViewport.js"
      )
    );

    assert.ok(
      REQUIRED_FILES.includes(
        "client/src/styles/mobileChat.css"
      )
    );
  }
);

// TEST 2

test(
  "existing nonempty required files pass",
  (t) => {
    const root = fixture(t);

    createFile(
      root,
      "example.js",
      "module.exports = {};"
    );

    assert.deepEqual(
      checkRequiredFiles(
        root,
        ["example.js"]
      ),
      [
        {
          file: "example.js",
          passed: true,
        },
      ]
    );
  }
);

// TEST 3

test(
  "missing required files fail",
  (t) => {
    const root = fixture(t);

    const results =
      checkRequiredFiles(
        root,
        ["missing.js"]
      );

    assert.equal(
      results[0].passed,
      false
    );
  }
);

// TEST 4

test(
  "empty required files fail",
  (t) => {
    const root = fixture(t);

    createFile(
      root,
      "empty.js",
      ""
    );

    assert.equal(
      checkRequiredFiles(
        root,
        ["empty.js"]
      )[0].passed,
      false
    );
  }
);

// TEST 5

test(
  "successful pilot gate is accepted",
  () => {
    const result = {
      status: 0,

      stdout:
        "PASS     Client build\n" +
        "PASS     client dependency audit\n" +
        "Automated checks: PASS\n" +
        "Production release: BLOCKED\n",
    };

    assert.equal(
      evaluateGate(result),
      true
    );
  }
);

// TEST 6

test(
  "failed security checks reject the gate",
  () => {
    const result = {
      status: 0,

      stdout:
        "FAIL     client dependency audit\n" +
        "Automated checks: FAIL\n",
    };

    assert.equal(
      evaluateGate(result),
      false
    );
  }
);

// TEST 7

test(
  "nonzero exit code rejects the gate",
  () => {
    assert.equal(
      evaluateGate({
        status: 1,
        stdout:
          "Automated checks: PASS\n",
      }),
      false
    );
  }
);

// TEST 8

test(
  "timeout and interrupted execution are rejected",
  () => {
    assert.equal(
      evaluateGate({
        status: null,
        error: new Error("Timeout"),
        stdout: "",
      }),
      false
    );

    assert.equal(
      evaluateGate({
        status: null,
        signal: "SIGTERM",
        stdout: "",
      }),
      false
    );
  }
);

// TEST 9

test(
  "missing success summary rejects the gate",
  () => {
    assert.equal(
      evaluateGate({
        status: 0,
        stdout: "PASS     Client build\n",
      }),
      false
    );
  }
);

// TEST 10

test(
  "expected ws override is recognized",
  (t) => {
    const root = fixture(t);

    createFile(
      root,
      "client/package.json",
      JSON.stringify({
        overrides: {
          "engine.io-client": {
            ws: "8.23.0",
          },
        },
      })
    );

    assert.equal(
      checkClientOverride(root),
      true
    );
  }
);

// TEST 11

test(
  "missing or incorrect ws override is rejected",
  (t) => {
    const root = fixture(t);

    assert.equal(
      checkClientOverride(root),
      false
    );

    createFile(
      root,
      "client/package.json",
      JSON.stringify({
        overrides: {
          "engine.io-client": {
            ws: "8.21.3",
          },
        },
      })
    );

    assert.equal(
      checkClientOverride(root),
      false
    );
  }
);

// TEST 12

test(
  "final report is created without approving production",
  (t) => {
    const root = fixture(t);

    const file = writeReport(root, {
      project: "ManChat",
      automatedChecks: "PASS",
      productionRelease: "BLOCKED",
    });

    const report = JSON.parse(
      fs.readFileSync(file, "utf8")
    );

    assert.equal(
      report.project,
      "ManChat"
    );

    assert.equal(
      report.automatedChecks,
      "PASS"
    );

    assert.equal(
      report.productionRelease,
      "BLOCKED"
    );
  }
);
