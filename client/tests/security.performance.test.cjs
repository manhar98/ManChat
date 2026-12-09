const test=require('node:test');const assert=require('node:assert/strict');const {patchApp,patchAdmin}=require('../../scripts/installSecurityStep5.cjs');
const app='import React, { useState } from "react";\nimport Register from "./components/Register";\nimport Profile from "./components/Profile";\nimport ForgotPassword from "./components/ForgotPassword";\nfunction App() {\n return (\n    <div>\n      {user ? (<Profile />) : (<Login />)}\n      )}\n    </div>\n );\n}';
const admin="import { useState, useRef, useEffect, useId } from 'react';\nimport AdminDashboard from './AdminDashboard.jsx';\n<dialog><AdminDashboard titleId={titleId} open={opened}/></dialog>";
test('lazy app imports',()=>{const s=patchApp(app);for(const n of ['Register','Profile','ForgotPassword'])assert.ok(s.includes(`lazy(() => import("./components/${n}.jsx"))`));assert.ok(s.includes('<LazyScreen key='));});
test('app idempotent',()=>assert.equal(patchApp(patchApp(app)),patchApp(app)));
test('admin lazy and conditional',()=>{const s=patchAdmin(admin);assert.ok(s.includes("lazy(() => import('./AdminDashboard.jsx'))"));assert.ok(s.includes('{opened && <LazyScreen>'));assert.ok(s.includes("import './AdminDashboard.css'"));});
test('admin idempotent',()=>assert.equal(patchAdmin(patchAdmin(admin)),patchAdmin(admin)));
test('unexpected files rejected',()=>{assert.throws(()=>patchApp('custom app'));assert.throws(()=>patchAdmin('custom admin'));});
