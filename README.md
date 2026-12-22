# Tasker

A standalone, login-free task workspace with a status board and status-grouped list. Tasks support priorities, due dates, categories, progress updates, and file/photo attachments.

## Run locally

```bash
npm install
npm run dev
```

## Storage model

This first release stores task records in the browser's local storage and file/photo attachments in IndexedDB. It does not require an account, server, or environment variables. Data stays in the browser profile and device where it was entered; it is not synchronized between different browsers or devices. Clearing browser site data will remove the local tasks and attachments. There is not yet an in-app backup/export feature.

## Build

```bash
npm run build
```
