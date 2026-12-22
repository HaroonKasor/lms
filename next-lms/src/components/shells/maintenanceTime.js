// Display helper for the maintenance page (kept out of page.js, which may
// only export Next.js page fields).

const TIME_ZONE = 'Asia/Bangkok';

/** ISO instant → { date: "28 ต.ค. 2569", time: "02:00" } in Thai time, Buddhist era. */
export function formatMaintenanceTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return {
        date: date.toLocaleDateString('th-TH-u-ca-buddhist', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE }),
        time: date.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TIME_ZONE }),
    };
}
