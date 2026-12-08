# HelpDesk Web App

Standalone web client for **AHL HelpDesk** — an employee grievance and issue-resolution portal integrated with **AHL Task Manager**.

- **Live URL:** https://ahl-helpdesk.vercel.app
- **Backend API:** Proxied via `vercel.json` (`/api/:path*` -> `https://ahl-task-manager.vercel.app/api/:path*`)

## Features
- WhatsApp OTP authentication using AHL Task Manager user accounts (`/api/auth/login`, `/api/auth/verify-otp`, `/api/auth/me`)
- Employee issue submission with idempotency support and real-time status tracking
- Sole HR resolver workflow (`user-amit`) with solution proposal, creator-only acceptance/closure, and rejection with reason
- WhatsApp task-assignment notifications handled by the AHL Task Manager backend

## Tech Stack
- React 18 + TypeScript + Vite
- Lucide Icons
- Hosted on Vercel (`ahl-helpdesk`)

## Local Development

```bash
npm install
npm run dev
```

- Local Vite dev server runs on `http://localhost:3001` and proxies `/api` requests to `http://localhost:3000` (local AHL Task Manager Next.js server).

## Production Build

```bash
npm run build
```

## Related Repositories
- **Backend & AHL Task Manager:** `ahl-official/ahl-task-manager`
- **Android App:** `ahl-official/helpdesk-android`
