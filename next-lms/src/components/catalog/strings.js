// Copy for the course catalogue (/courses, Figma B1.1 472:14456, B1.1b
// 472:14784, B1.1c 472:15014) and global search (/search, B10.1 447:14606,
// B10.2 447:14856). Thai only this round; an English block can be added beside
// `th` later without touching the components.

export const catalogStrings = {
    th: {
        // Metadata
        metaCatalogTitle: 'คอร์สทั้งหมด · GoSkillUp',
        metaCatalogDescription: 'ค้นหาและเลือกเรียนคอร์สออนไลน์จาก GoSkillUp กรองตามหมวดหมู่ ระดับ และรูปแบบการเรียน',
        metaSearchTitle: 'ค้นหา · GoSkillUp',
        metaSearchTitleFor: (q) => `ค้นหา “${q}” · GoSkillUp`,
        metaSearchDescription: 'ค้นหาคอร์ส เส้นทางการเรียน และผู้สอนบน GoSkillUp',

        // Catalogue head
        catalogTitle: 'คอร์สทั้งหมด',
        searchLabel: 'ค้นหาคอร์ส',
        searchPlaceholder: 'ค้นหาคอร์ส',
        searchSubmit: 'ค้นหา',
        clearSearch: 'ล้างคำค้นหา',
        askAiInstead: 'ลองถาม AI แทน',
        askAiHref: '/#landing-finder',
        categoriesLabel: 'หมวดหมู่',
        allCategories: 'ทั้งหมด',

        // Filter rail
        filters: 'ตัวกรอง',
        filtersWithCount: (n) => `ตัวกรอง (${n})`,
        filterCategory: 'หมวดหมู่',
        filterLevel: 'ระดับ',
        filterFormat: 'รูปแบบ',
        filterPrice: 'ราคา',
        freeOnly: 'เฉพาะคอร์สฟรี',
        allLevels: 'ทุกระดับ',
        allFormats: 'ทุกรูปแบบ',
        withCount: (label, n) => `${label} (${Number(n || 0).toLocaleString('th-TH')})`,
        clearFilters: 'ล้างตัวกรอง',
        clearAllFilters: 'ล้างตัวกรองทั้งหมด',
        applyFilters: 'ใช้ตัวกรอง',
        levels: {
            beginner: 'เริ่มต้น',
            intermediate: 'ปานกลาง',
            advanced: 'ขั้นสูง',
        },
        formats: {
            media: 'คลิปวิดีโอ',
            video: 'บทเรียนออนไลน์',
            exam: 'แบบทดสอบ',
            classroom: 'ในห้องเรียน',
            tincan: 'บทเรียนแบบโต้ตอบ',
        },

        // Sort
        sortLabel: 'เรียงตาม',
        sortPrefix: 'เรียงตาม:',
        sorts: {
            popular: 'ยอดนิยม',
            newest: 'ใหม่ล่าสุด',
            title: 'ชื่อคอร์ส ก–ฮ',
        },

        // Results
        showingCourses: (n) => `แสดง ${Number(n || 0).toLocaleString('th-TH')} คอร์ส`,
        foundCoursesFor: (n, q) => `พบ ${Number(n || 0).toLocaleString('th-TH')} คอร์ส สำหรับ "${q}"`,
        activeFilters: 'ตัวกรองที่ใช้อยู่',
        chipQuery: (q) => `คำค้น: ${q}`,
        chipLevel: (label) => `ระดับ: ${label}`,
        chipFormat: (label) => `รูปแบบ: ${label}`,
        chipFree: 'ฟรีเท่านั้น',
        removeFilter: (label) => `นำตัวกรอง ${label} ออก`,
        resultsRegion: 'ผลการค้นหาคอร์ส',
        loadingCourses: 'กำลังโหลดคอร์ส',

        // Pager (Figma 472:14773)
        pagination: 'เลขหน้า',
        previousPage: 'หน้าก่อนหน้า',
        nextPage: 'หน้าถัดไป',
        goToPage: (n) => `ไปหน้า ${n}`,
        pageOf: (page, count) => `หน้า ${page} จาก ${count}`,

        // States
        emptyCatalog: 'ยังไม่มีคอร์สที่เปิดให้เรียน',
        noMatchFilters: 'ไม่พบคอร์สที่ตรงกับตัวกรองนี้',
        tryTheseTerms: 'ลองค้นหาคำเหล่านี้',
        popularStart: 'คอร์สที่ผู้เรียนส่วนใหญ่เริ่มต้น',
        catalogError: 'โหลดรายการคอร์สไม่สำเร็จ',
        retry: 'ลองใหม่',

        // Search (B10.x)
        searchPageTitle: 'ค้นหา',
        searchAllPlaceholder: 'ค้นหาคอร์ส เส้นทางการเรียน หรือผู้สอน',
        foundFor: (n, q) => `พบ ${Number(n || 0).toLocaleString('th-TH')} รายการ สำหรับ "${q}"`,
        noResultsFor: (q) => `ไม่พบคอร์สที่ตรงกับ "${q}"`,
        tryThis: 'ลองแบบนี้',
        tellAi: 'หรือเล่าให้ AI ฟังว่าอยากเรียนอะไร',
        searchPrompt: 'ค้นหาคอร์ส เส้นทางการเรียน และผู้สอน',
        searchTooShort: 'พิมพ์อย่างน้อย 2 ตัวอักษร',
        searchTypes: 'ประเภทผลลัพธ์',
        types: {
            all: 'ทั้งหมด',
            courses: 'คอร์ส',
            paths: 'เส้นทางการเรียน',
            instructors: 'ผู้สอน',
        },
        typeWithCount: (label, n) => `${label} (${Number(n || 0).toLocaleString('th-TH')})`,
        groupCount: (n) => Number(n || 0).toLocaleString('th-TH'),
        seeAll: 'ดูทั้งหมด',
        seeAllCourses: (q) => `ดูคอร์สทั้งหมดที่ตรงกับ "${q}"`,
        noneInType: 'ไม่พบผลลัพธ์ในหมวดนี้',
        showAllTypes: 'ดูผลลัพธ์ทั้งหมด',
        allInstructors: 'ผู้สอนทั้งหมด',
        noInstructors: 'ยังไม่มีผู้สอน',
        searchError: 'ค้นหาไม่สำเร็จ',
        loadingResults: 'กำลังค้นหา',
        searchRegion: 'ผลการค้นหา',

        // Coded API errors whose backend text is English (ui rules §7)
        errors: {
            INVALID_QUERY: 'คำค้นหาไม่ถูกต้อง พิมพ์ 2–100 ตัวอักษรแล้วลองอีกครั้ง',
            RATE_LIMITED: 'ค้นหาบ่อยเกินไป รอสักครู่แล้วลองใหม่',
            INTERNAL_ERROR: 'ระบบขัดข้องชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่',
        },
    },
};

export const c = catalogStrings.th;
