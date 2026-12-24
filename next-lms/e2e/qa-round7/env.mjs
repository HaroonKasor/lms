// Point the shared phase7 helpers at the QA round 7 dev server (never 3000/3001).
process.env.QA_BASE = process.env.QA_BASE || 'http://localhost:3005';
