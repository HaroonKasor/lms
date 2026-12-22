// Copy for notifications (Figma L4.1 282:891, L4.2 282:1020, L4.3 375:1883).
// Thai only this round.

export const notificationStrings = {
    th: {
        metaTitle: 'การแจ้งเตือน · GoSkillUp',
        title: 'การแจ้งเตือน',
        markAll: 'ทำเครื่องหมายอ่านทั้งหมด',
        markedAll: 'ทำเครื่องหมายอ่านทั้งหมดแล้ว',
        markFailed: 'ทำเครื่องหมายไม่สำเร็จ ลองใหม่อีกครั้ง',
        tabsLabel: 'ตัวกรองการแจ้งเตือน',
        all: 'ทั้งหมด',
        unread: 'ยังไม่อ่าน',
        unreadCount: (n) => `ยังไม่อ่าน ${n} รายการ`,
        unreadDot: 'ยังไม่อ่าน',
        loadMore: 'ดูเพิ่ม',
        emptyAll: 'ยังไม่มีการแจ้งเตือน',
        emptyUnread: 'ไม่มีการแจ้งเตือนที่ยังไม่อ่าน',
        error: 'โหลดการแจ้งเตือนไม่สำเร็จ',
        retry: 'ลองใหม่',
        loading: 'กำลังโหลดการแจ้งเตือน',
        justNow: 'เมื่อสักครู่',
        minutesAgo: (n) => `${n} นาทีก่อน`,
        hoursAgo: (n) => `${n} ชม. ก่อน`,
        yesterday: 'เมื่อวาน',
        daysAgo: (n) => `${n} วันก่อน`,
    },
};

export const n = notificationStrings.th;
