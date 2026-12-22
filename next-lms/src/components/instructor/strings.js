// Copy for the public instructor profile (Figma B9.1 447:14441). Thai only this round.

export const instructorStrings = {
    th: {
        metaTitle: (name) => `${name} · ผู้สอน · GoSkillUp`,
        metaFallbackTitle: 'ผู้สอน · GoSkillUp',
        metaDescription: (name, n) => `คอร์สของ ${name} บน GoSkillUp ทั้งหมด ${n} คอร์ส`,
        breadcrumb: 'ผู้สอน',
        expertise: 'ความเชี่ยวชาญ',
        stats: 'สถิติผู้สอน',
        courses: 'คอร์ส',
        learners: 'ผู้เรียน',
        coursesTitle: 'คอร์สของผู้สอน',
        courseCount: (n) => `${Number(n || 0).toLocaleString('th-TH')} คอร์ส`,
        noCourses: 'ยังไม่มีคอร์สที่เปิดให้เรียน',
        error: 'โหลดข้อมูลผู้สอนไม่สำเร็จ',
        retry: 'ลองใหม่',
        loading: 'กำลังโหลดข้อมูลผู้สอน',
    },
};

export const s = instructorStrings.th;
