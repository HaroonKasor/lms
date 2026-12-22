// Copy for learning results (Figma L5.2 282:1267, L5.3 375:2060). Thai only this round.

export const resultStrings = {
    th: {
        metaTitle: 'ผลการเรียน · GoSkillUp',
        title: 'ผลการเรียน',
        totalTime: 'เวลาเรียนรวม',
        completed: 'เรียนจบแล้ว',
        learning: 'กำลังเรียน',
        courses: (n) => `${Number(n || 0).toLocaleString('th-TH')} คอร์ส`,
        zeroTime: '0 น.',
        tableCaption: 'ผลการเรียนรายคอร์ส',
        colCourse: 'คอร์ส',
        colStatus: 'สถานะ',
        colProgress: 'ความคืบหน้า',
        colScore: 'คะแนน',
        colCompleted: 'วันที่เรียนจบ',
        colHours: 'ชั่วโมง',
        totalRow: 'รวมเวลาเรียนทั้งหมด',
        progressOf: (name) => `ความคืบหน้า ${name}`,
        statusCompleted: 'เรียนจบ',
        statusLearning: 'กำลังเรียน',
        statusPending: 'รออนุมัติ',
        statusOther: 'ยังไม่เริ่ม',
        statusSuspended: 'ถูกระงับ',
        statusRejected: 'ไม่ได้รับอนุมัติ',
        statusCancelled: 'ยกเลิกแล้ว',
        empty: 'ยังไม่มีผลการเรียน',
        browse: 'ดูคอร์สทั้งหมด',
        error: 'โหลดผลการเรียนไม่สำเร็จ',
        retry: 'ลองใหม่',
        loading: 'กำลังโหลดผลการเรียน',
    },
};

export const r = resultStrings.th;
