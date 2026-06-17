const { createApp, ref, reactive, computed, watch, onMounted, markRaw } = Vue;
const { ElMessage, ElMessageBox } = ElementPlus;

const CLIENT_PAGINATION_THRESHOLD = 1000;

const app = createApp({
  setup() {
    const activeTab = ref('config');
    const editingFieldIndex = ref(-1);
    const generating = ref(false);
    const loadingPage = ref(false);
    const paginationMode = ref('client');
    const serverTotalCount = ref(10000);

    const generatedData = ref([]);
    const currentPageData = ref([]);

    const generateCount = ref(100);
    const actualGeneratedCount = ref(0);
    const currentPage = ref(1);
    const pageSize = ref(20);
    const seed = ref(12345);
    const selectedTemplate = ref('');
    const fieldTypes = ref([]);
    const formats = ref([]);
    const templates = ref([]);

    const maskInputTab = ref('json');
    const maskInputJson = ref('');
    const maskFields = ref([]);
    const maskTypes = ref([]);
    const maskSeed = ref(12345);
    const masking = ref(false);
    const unmasking = ref(false);
    const maskAnalyzing = ref(false);
    const maskOriginalData = ref([]);
    const maskResultData = ref([]);
    const maskStatistics = ref(null);
    const maskMappings = ref({});
    const maskReverseMappings = ref({});
    const maskOptions = reactive({
      preserveStatistics: true,
      preserveFormat: true
    });

    const modelForm = reactive({
      name: '用户',
      fields: []
    });

    const currentField = computed(() => {
      if (editingFieldIndex.value >= 0 && editingFieldIndex.value < modelForm.fields.length) {
        return modelForm.fields[editingFieldIndex.value];
      }
      return null;
    });

    const hasDataToDisplay = computed(() => {
      if (paginationMode.value === 'client') {
        return generatedData.value.length > 0;
      }
      return currentPageData.value.length > 0;
    });

    const hasDataToExport = computed(() => {
      if (paginationMode.value === 'client') {
        return generatedData.value.length > 0;
      }
      return currentPageData.value.length > 0;
    });

    const displayTotalCount = computed(() => {
      if (paginationMode.value === 'client') {
        return generatedData.value.length;
      }
      return serverTotalCount.value;
    });

    const generateApiExample = computed(() => {
      return `// 请求 - 前端分页（一次性生成）
POST /api/generate
Content-Type: application/json

{
  "model": {
    "name": "${modelForm.name}",
    "fields": [...]
  },
  "count": 100,
  "seed": ${seed.value}
}

// 响应
{
  "success": true,
  "data": {
    "total": 100,
    "seed": ${seed.value},
    "data": [...]
  }
}`;
    });

    const pageApiExample = computed(() => {
      return `// 请求 - 后端分页（按需加载）
POST /api/generate/skip
Content-Type: application/json

{
  "model": {
    "name": "${modelForm.name}",
    "fields": [...]
  },
  "skip": 0,
  "limit": 20,
  "seed": ${seed.value},
  "total": 10000
}

// 响应
{
  "success": true,
  "data": {
    "data": [...],
    "total": 10000,
    "skip": 0,
    "limit": 20,
    "seed": ${seed.value}
  }
}`;
    });

    const maskApiExample = computed(() => {
      const sampleFields = maskFields.value.length > 0 
        ? JSON.stringify(maskFields.value, null, 4)
        : `[
    { "name": "name", "type": "name", "config": { "preserveGender": true } },
    { "name": "phone", "type": "phone" },
    { "name": "age", "type": "number", "config": { "noise": 0.1 } }
  ]`;
      
      return `// 请求 - 数据脱敏
POST /api/mask
Content-Type: application/json

{
  "data": [
    { "name": "张三", "phone": "13800138000", "age": 25 },
    { "name": "李四", "phone": "13900139000", "age": 30 }
  ],
  "fields": ${sampleFields},
  "seed": ${maskSeed.value},
  "options": {
    "preserveStatistics": true,
    "preserveFormat": true
  }
}

// 响应
{
  "success": true,
  "data": {
    "data": [
      { "name": "王强", "phone": "13812345678", "age": 24.8 },
      { "name": "李明", "phone": "13987654321", "age": 30.5 }
    ],
    "seed": ${maskSeed.value},
    "mappings": {...},
    "reverseMappings": {...},
    "statistics": {...}
  }
}`;
    });

    const hasMaskInputData = computed(() => {
      try {
        const data = JSON.parse(maskInputJson.value);
        return Array.isArray(data) && data.length > 0;
      } catch {
        return false;
      }
    });

    const canAnalyzeMaskData = computed(() => {
      return hasMaskInputData.value && maskFields.value.length > 0;
    });

    const canExecuteMask = computed(() => {
      return hasMaskInputData.value && maskFields.value.length > 0;
    });

    const canUnmask = computed(() => {
      return maskResultData.value.length > 0 && 
             Object.keys(maskReverseMappings.value).length > 0;
    });

    const getDefaultRule = (type) => {
      switch (type) {
        case 'string':
          return {
            format: null,
            pattern: null,
            minLength: 1,
            maxLength: 20,
            options: [],
            prefix: '',
            suffix: ''
          };
        case 'number':
          return {
            min: 0,
            max: 100,
            decimal: 0,
            step: 1
          };
        case 'boolean':
          return {
            probability: 0.5
          };
        case 'date':
          return {
            min: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19),
            max: new Date().toISOString().slice(0, 19),
            format: 'YYYY-MM-DD HH:mm:ss'
          };
        case 'enum':
          return {
            options: [],
            weights: []
          };
        default:
          return {};
      }
    };

    const addField = () => {
      const newField = {
        name: `field_${modelForm.fields.length + 1}`,
        label: `字段${modelForm.fields.length + 1}`,
        type: 'string',
        rule: getDefaultRule('string'),
        nullable: false,
        nullProbability: 0
      };
      modelForm.fields.push(newField);
      editingFieldIndex.value = modelForm.fields.length - 1;
      ElMessage.success('字段已添加');
    };

    const removeField = (index) => {
      ElMessageBox.confirm('确定要删除这个字段吗？', '提示', {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning'
      }).then(() => {
        modelForm.fields.splice(index, 1);
        if (editingFieldIndex.value >= modelForm.fields.length) {
          editingFieldIndex.value = modelForm.fields.length - 1;
        }
        ElMessage.success('字段已删除');
      }).catch(() => {});
    };

    const selectField = (index) => {
      editingFieldIndex.value = index;
    };

    const onTypeChange = (newType) => {
      if (currentField.value) {
        currentField.value.rule = getDefaultRule(newType);
      }
    };

    const getTypeIcon = (type) => {
      const icons = {
        string: '📝',
        number: '🔢',
        boolean: '✅',
        date: '📅',
        enum: '📋'
      };
      return icons[type] || '❓';
    };

    const getTypeLabel = (type) => {
      const labels = {
        string: '字符串',
        number: '数字',
        boolean: '布尔值',
        date: '日期',
        enum: '枚举'
      };
      return labels[type] || type;
    };

    const randomSeed = () => {
      seed.value = Math.floor(Math.random() * 999999999);
    };

    const formatCellValue = (value) => {
      if (value === null || value === undefined) {
        return 'null';
      }
      if (typeof value === 'boolean') {
        return value ? '是' : '否';
      }
      if (typeof value === 'number') {
        return value.toLocaleString();
      }
      return value;
    };

    const onPaginationModeChange = (mode) => {
      generatedData.value = [];
      currentPageData.value = [];
      currentPage.value = 1;
      actualGeneratedCount.value = 0;

      if (mode === 'server' && generateCount.value > CLIENT_PAGINATION_THRESHOLD) {
        serverTotalCount.value = generateCount.value;
      }
    };

    const generateData = async () => {
      if (modelForm.fields.length === 0) {
        ElMessage.warning('请至少添加一个字段');
        return;
      }

      if (paginationMode.value === 'client') {
        await generateClientMode();
      } else {
        await generateServerMode();
      }
    };

    const generateClientMode = async () => {
      if (generateCount.value > CLIENT_PAGINATION_THRESHOLD) {
        try {
          await ElMessageBox.confirm(
            `当前要生成 ${generateCount.value.toLocaleString()} 条数据，这可能会占用大量浏览器内存。\n\n建议切换到「后端分页」模式以获得更好的性能。\n\n是否继续使用前端分页模式？`,
            '大数据量警告',
            {
              confirmButtonText: '继续生成',
              cancelButtonText: '切换到后端分页',
              type: 'warning',
              dangerouslyUseHTMLString: true
            }
          );
        } catch {
          paginationMode.value = 'server';
          serverTotalCount.value = generateCount.value;
          ElMessage.info('已切换到后端分页模式');
          return;
        }
      }

      generating.value = true;
      try {
        const startTime = Date.now();
        const response = await fetch('/api/generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: modelForm,
            count: generateCount.value,
            seed: seed.value
          })
        });

        const result = await response.json();

        if (result.success) {
          generatedData.value = result.data.data;
          actualGeneratedCount.value = result.data.total;
          seed.value = result.data.seed;
          currentPage.value = 1;

          updateCurrentPageData();

          const duration = ((Date.now() - startTime) / 1000).toFixed(2);
          ElMessage.success(`成功生成 ${result.data.total.toLocaleString()} 条数据，耗时 ${duration}s`);
          activeTab.value = 'preview';
        } else {
          ElMessage.error(result.error || '生成失败');
        }
      } catch (error) {
        ElMessage.error('请求失败：' + error.message);
      } finally {
        generating.value = false;
      }
    };

    const generateServerMode = async () => {
      generating.value = true;
      currentPage.value = 1;
      try {
        await loadServerPage(1, pageSize.value);
        ElMessage.success(`后端分页模式已启动，总数据量：${serverTotalCount.value.toLocaleString()} 条`);
        activeTab.value = 'preview';
      } catch (error) {
        ElMessage.error('请求失败：' + error.message);
      } finally {
        generating.value = false;
      }
    };

    const loadServerPage = async (page, size) => {
      loadingPage.value = true;
      try {
        const skip = (page - 1) * size;
        const response = await fetch('/api/generate/skip', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: modelForm,
            skip: skip,
            limit: size,
            seed: seed.value,
            total: serverTotalCount.value
          })
        });

        const result = await response.json();

        if (result.success) {
          currentPageData.value = result.data.data;
          seed.value = result.data.seed;
        } else {
          throw new Error(result.error || '加载失败');
        }
      } finally {
        loadingPage.value = false;
      }
    };

    const updateCurrentPageData = () => {
      if (paginationMode.value === 'client') {
        const start = (currentPage.value - 1) * pageSize.value;
        const end = start + pageSize.value;
        currentPageData.value = generatedData.value.slice(start, end);
      }
    };

    const onPageChange = async (page) => {
      currentPage.value = page;

      if (paginationMode.value === 'client') {
        updateCurrentPageData();
      } else {
        await loadServerPage(page, pageSize.value);
      }
    };

    const onPageSizeChange = async (size) => {
      const oldPageSize = pageSize.value;
      pageSize.value = size;

      if (paginationMode.value === 'client') {
        const firstItemIndex = (currentPage.value - 1) * oldPageSize;
        currentPage.value = Math.floor(firstItemIndex / size) + 1;
        updateCurrentPageData();
      } else {
        currentPage.value = 1;
        await loadServerPage(1, size);
      }
    };

    const exportJSON = async () => {
      try {
        let exportCount, exportData;

        if (paginationMode.value === 'client') {
          exportCount = generatedData.value.length;
          exportData = generatedData.value;
        } else {
          ElMessage.info(`正在生成 ${serverTotalCount.value.toLocaleString()} 条数据并导出，请稍候...`);
          exportCount = serverTotalCount.value;
          exportData = null;
        }

        const response = await fetch('/api/export/json', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: modelForm,
            count: exportCount,
            seed: seed.value,
            data: exportData
          })
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || '导出失败');
        }

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${modelForm.name || 'data'}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        ElMessage.success(`JSON 导出成功，共 ${exportCount.toLocaleString()} 条数据`);
      } catch (error) {
        ElMessage.error('导出失败：' + error.message);
      }
    };

    const exportCSV = async () => {
      try {
        let exportCount, exportData;

        if (paginationMode.value === 'client') {
          exportCount = generatedData.value.length;
          exportData = generatedData.value;
        } else {
          ElMessage.info(`正在生成 ${serverTotalCount.value.toLocaleString()} 条数据并导出，请稍候...`);
          exportCount = serverTotalCount.value;
          exportData = null;
        }

        const response = await fetch('/api/export/csv', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: modelForm,
            count: exportCount,
            seed: seed.value,
            data: exportData
          })
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || '导出失败');
        }

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${modelForm.name || 'data'}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        ElMessage.success(`CSV 导出成功，共 ${exportCount.toLocaleString()} 条数据`);
      } catch (error) {
        ElMessage.error('导出失败：' + error.message);
      }
    };

    const applyTemplate = async (templateName) => {
      if (!templateName) return;

      const template = templates.value.find(t => t.name === templateName);
      if (template) {
        modelForm.name = template.label;
        modelForm.fields = JSON.parse(JSON.stringify(template.fields));
        editingFieldIndex.value = 0;
        ElMessage.success(`已应用模板：${template.label}`);
      }
    };

    const getDefaultMaskConfig = (type) => {
      switch (type) {
        case 'name':
          return { preserveGender: true, preserveSurname: false };
        case 'phone':
          return { preserveSuffixPattern: false };
        case 'email':
          return { preserveUsernameLength: true, preserveDomain: false };
        case 'idCard':
          return { preserveRegion: false, preserveBirthday: false };
        case 'bankCard':
          return { addLuhnCheck: true };
        case 'number':
          return { noise: 0.1, decimal: 2 };
        case 'date':
          return { noiseDays: 30, format: 'YYYY-MM-DD HH:mm:ss' };
        case 'string':
          return { minLength: 1, maxLength: 20, pattern: null };
        case 'custom':
          return { pattern: null, options: [], weights: [] };
        default:
          return {};
      }
    };

    const addMaskField = () => {
      const newField = {
        name: `field_${maskFields.value.length + 1}`,
        label: `字段${maskFields.value.length + 1}`,
        type: 'string',
        config: getDefaultMaskConfig('string')
      };
      maskFields.value.push(newField);
      ElMessage.success('脱敏字段已添加');
    };

    const removeMaskField = (index) => {
      ElMessageBox.confirm('确定要删除这个脱敏字段吗？', '提示', {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning'
      }).then(() => {
        maskFields.value.splice(index, 1);
        ElMessage.success('脱敏字段已删除');
      }).catch(() => {});
    };

    const onMaskTypeChange = (index, newType) => {
      if (maskFields.value[index]) {
        maskFields.value[index].config = getDefaultMaskConfig(newType);
      }
    };

    const autoDetectMaskFields = () => {
      try {
        const data = JSON.parse(maskInputJson.value);
        if (!Array.isArray(data) || data.length === 0) {
          ElMessage.warning('请先输入有效的JSON数据');
          return;
        }

        const sampleRow = data[0];
        const detectedFields = [];

        for (const [key, value] of Object.entries(sampleRow)) {
          let detectedType = 'string';
          let config = {};

          const valueStr = String(value).toLowerCase();

          if (/^[\u4e00-\u9fa5]{2,4}$/.test(value) && !/[省市县区镇村路街号]/.test(value)) {
            detectedType = 'name';
            config = getDefaultMaskConfig('name');
          } else if (/^1[3-9]\d{9}$/.test(valueStr.replace(/\D/g, ''))) {
            detectedType = 'phone';
            config = getDefaultMaskConfig('phone');
          } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valueStr)) {
            detectedType = 'email';
            config = getDefaultMaskConfig('email');
          } else if (/^\d{17}[\dXx]$/.test(valueStr.replace(/\D/g, ''))) {
            detectedType = 'idCard';
            config = getDefaultMaskConfig('idCard');
          } else if (/^\d{16,19}$/.test(valueStr.replace(/\D/g, ''))) {
            detectedType = 'bankCard';
            config = getDefaultMaskConfig('bankCard');
          } else if (!isNaN(Number(value)) && typeof value === 'number') {
            detectedType = 'number';
            config = getDefaultMaskConfig('number');
          } else if (!isNaN(new Date(value).getTime())) {
            detectedType = 'date';
            config = getDefaultMaskConfig('date');
          } else {
            detectedType = 'string';
            config = getDefaultMaskConfig('string');
          }

          detectedFields.push({
            name: key,
            label: key,
            type: detectedType,
            config: config
          });
        }

        maskFields.value = detectedFields;
        ElMessage.success(`已自动识别 ${detectedFields.length} 个字段`);
      } catch (error) {
        ElMessage.error('JSON解析失败，请检查格式');
      }
    };

    const randomMaskSeed = () => {
      maskSeed.value = Math.floor(Math.random() * 999999999);
    };

    const loadSampleMaskData = () => {
      maskInputJson.value = JSON.stringify([
        {
          "id": 1,
          "name": "张伟",
          "gender": "男",
          "phone": "13812345678",
          "email": "zhangwei@example.com",
          "idCard": "110101199001011234",
          "age": 34,
          "salary": 15000.50,
          "address": "北京市朝阳区建国路88号",
          "bankCard": "6222021234567890123",
          "registerDate": "2020-03-15 10:30:00"
        },
        {
          "id": 2,
          "name": "李娜",
          "gender": "女",
          "phone": "13987654321",
          "email": "lina@qq.com",
          "idCard": "310101199205152345",
          "age": 32,
          "salary": 18500.00,
          "address": "上海市浦东新区张江高科技园区",
          "bankCard": "6227009876543210987",
          "registerDate": "2019-08-22 14:20:00"
        },
        {
          "id": 3,
          "name": "王强",
          "gender": "男",
          "phone": "18611112222",
          "email": "wangqiang@163.com",
          "idCard": "440101198812203456",
          "age": 36,
          "salary": 22000.75,
          "address": "广州市天河区珠江新城",
          "bankCard": "6217001122334455667",
          "registerDate": "2018-11-05 09:15:00"
        },
        {
          "id": 4,
          "name": "赵敏",
          "gender": "女",
          "phone": "13700001111",
          "email": "zhaomin@gmail.com",
          "idCard": "510101199508084567",
          "age": 29,
          "salary": 12800.00,
          "address": "成都市武侯区天府大道",
          "bankCard": "6222039988776655443",
          "registerDate": "2021-01-18 16:45:00"
        },
        {
          "id": 5,
          "name": "陈磊",
          "gender": "男",
          "phone": "13566668888",
          "email": "chenlei@outlook.com",
          "idCard": "330101199103155678",
          "age": 33,
          "salary": 17500.25,
          "address": "杭州市西湖区文三路",
          "bankCard": "6228481122334455778",
          "registerDate": "2020-06-30 11:00:00"
        }
      ], null, 2);
      maskInputTab.value = 'json';
      ElMessage.success('示例数据已加载，点击「自动识别字段」快速配置');
    };

    const handleFileUpload = (file) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const content = e.target.result;
          if (file.name.endsWith('.json')) {
            const data = JSON.parse(content);
            if (Array.isArray(data)) {
              maskInputJson.value = JSON.stringify(data, null, 2);
              ElMessage.success(`已加载 ${data.length} 条数据`);
            } else {
              ElMessage.error('JSON文件必须是数组格式');
            }
          } else if (file.name.endsWith('.csv')) {
            const lines = content.split('\n').filter(l => l.trim());
            if (lines.length < 2) {
              ElMessage.error('CSV文件数据不足');
              return;
            }
            const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
            const data = [];
            for (let i = 1; i < lines.length; i++) {
              const values = lines[i].split(',').map(v => v.trim().replace(/^"|"$/g, ''));
              const row = {};
              headers.forEach((h, idx) => {
                row[h] = values[idx] || '';
              });
              data.push(row);
            }
            maskInputJson.value = JSON.stringify(data, null, 2);
            ElMessage.success(`已加载 ${data.length} 条数据`);
          }
        } catch (error) {
          ElMessage.error('文件解析失败：' + error.message);
        }
      };
      reader.readAsText(file.raw);
    };

    const parseMaskInputData = () => {
      try {
        const data = JSON.parse(maskInputJson.value);
        if (!Array.isArray(data)) {
          throw new Error('数据必须是数组格式');
        }
        return data;
      } catch (error) {
        ElMessage.error('JSON解析失败：' + error.message);
        return null;
      }
    };

    const analyzeMaskData = async () => {
      const data = parseMaskInputData();
      if (!data) return;

      maskAnalyzing.value = true;
      try {
        const response = await fetch('/api/mask/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            data: data,
            fields: maskFields.value,
            seed: maskSeed.value,
            options: maskOptions
          })
        });

        const result = await response.json();
        if (result.success) {
          maskStatistics.value = result.data.statistics;
          maskSeed.value = result.data.seed;
          ElMessage.success('数据分析完成');
        } else {
          ElMessage.error(result.error || '分析失败');
        }
      } catch (error) {
        ElMessage.error('请求失败：' + error.message);
      } finally {
        maskAnalyzing.value = false;
      }
    };

    const executeMask = async () => {
      const data = parseMaskInputData();
      if (!data) return;

      masking.value = true;
      try {
        const startTime = Date.now();
        const response = await fetch('/api/mask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            data: data,
            fields: maskFields.value,
            seed: maskSeed.value,
            options: maskOptions
          })
        });

        const result = await response.json();
        if (result.success) {
          maskOriginalData.value = data;
          maskResultData.value = result.data.data;
          maskSeed.value = result.data.seed;
          maskMappings.value = result.data.mappings;
          maskReverseMappings.value = result.data.reverseMappings;
          maskStatistics.value = result.data.statistics;

          const duration = ((Date.now() - startTime) / 1000).toFixed(2);
          ElMessage.success(`脱敏完成，共处理 ${result.data.maskedCount} 条数据，耗时 ${duration}s`);
        } else {
          ElMessage.error(result.error || '脱敏失败');
        }
      } catch (error) {
        ElMessage.error('请求失败：' + error.message);
      } finally {
        masking.value = false;
      }
    };

    const executeUnmask = async () => {
      if (maskResultData.value.length === 0) {
        ElMessage.warning('请先执行脱敏操作');
        return;
      }

      unmasking.value = true;
      try {
        const response = await fetch('/api/mask/unmask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            data: maskResultData.value,
            fields: maskFields.value,
            reverseMappings: maskReverseMappings.value,
            seed: maskSeed.value
          })
        });

        const result = await response.json();
        if (result.success) {
          maskInputJson.value = JSON.stringify(result.data.data, null, 2);
          maskResultData.value = [];
          ElMessage.success('数据已还原，原始数据已显示在输入框中');
        } else {
          ElMessage.error(result.error || '还原失败');
        }
      } catch (error) {
        ElMessage.error('请求失败：' + error.message);
      } finally {
        unmasking.value = false;
      }
    };

    const exportMaskJSON = () => {
      if (maskResultData.value.length === 0) return;

      const blob = new Blob([JSON.stringify(maskResultData.value, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `masked_data_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      ElMessage.success('JSON导出成功');
    };

    const exportMaskCSV = () => {
      if (maskResultData.value.length === 0) return;

      const headers = maskFields.value.map(f => f.name);
      const headerLine = headers.join(',');
      const lines = [headerLine];

      maskResultData.value.forEach(row => {
        const values = headers.map(h => {
          const val = row[h];
          if (val === null || val === undefined) return '';
          const str = String(val);
          return str.includes(',') ? `"${str}"` : str;
        });
        lines.push(values.join(','));
      });

      const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `masked_data_${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      ElMessage.success('CSV导出成功');
    };

    const copyMaskMappings = () => {
      const mappingData = {
        seed: maskSeed.value,
        mappings: maskMappings.value,
        reverseMappings: maskReverseMappings.value
      };
      navigator.clipboard.writeText(JSON.stringify(mappingData, null, 2)).then(() => {
        ElMessage.success('映射表已复制到剪贴板');
      }).catch(() => {
        ElMessage.error('复制失败，请手动复制');
      });
    };

    const loadMeta = async () => {
      try {
        const [typesRes, templatesRes, maskTypesRes] = await Promise.all([
          fetch('/api/types'),
          fetch('/api/templates'),
          fetch('/api/mask/types')
        ]);

        const typesData = await typesRes.json();
        const templatesData = await templatesRes.json();
        const maskTypesData = await maskTypesRes.json();

        if (typesData.success) {
          fieldTypes.value = typesData.data.types;
          formats.value = typesData.data.formats;
        }

        if (templatesData.success) {
          templates.value = templatesData.data;
        }

        if (maskTypesData.success) {
          maskTypes.value = maskTypesData.data.types;
        }
      } catch (error) {
        console.error('加载元数据失败:', error);
      }
    };

    const initDefaultModel = () => {
      modelForm.fields = [
        {
          name: 'id',
          label: 'ID',
          type: 'number',
          rule: { min: 1, max: 99999, decimal: 0, step: 1 },
          nullable: false,
          nullProbability: 0
        },
        {
          name: 'name',
          label: '姓名',
          type: 'string',
          rule: { format: 'chineseName', pattern: null, minLength: 1, maxLength: 20, options: [], prefix: '', suffix: '' },
          nullable: false,
          nullProbability: 0
        },
        {
          name: 'email',
          label: '邮箱',
          type: 'string',
          rule: { format: 'email', pattern: null, minLength: 1, maxLength: 20, options: [], prefix: '', suffix: '' },
          nullable: false,
          nullProbability: 0
        },
        {
          name: 'phone',
          label: '手机号',
          type: 'string',
          rule: { format: 'phone', pattern: null, minLength: 1, maxLength: 20, options: [], prefix: '', suffix: '' },
          nullable: true,
          nullProbability: 0.1
        },
        {
          name: 'age',
          label: '年龄',
          type: 'number',
          rule: { min: 18, max: 65, decimal: 0, step: 1 },
          nullable: false,
          nullProbability: 0
        },
        {
          name: 'gender',
          label: '性别',
          type: 'enum',
          rule: { options: ['男', '女', '未知'], weights: [0.48, 0.48, 0.04] },
          nullable: false,
          nullProbability: 0
        },
        {
          name: 'status',
          label: '状态',
          type: 'boolean',
          rule: { probability: 0.85 },
          nullable: false,
          nullProbability: 0
        },
        {
          name: 'createdAt',
          label: '创建时间',
          type: 'date',
          rule: {
            min: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19),
            max: new Date().toISOString().slice(0, 19),
            format: 'YYYY-MM-DD HH:mm:ss'
          },
          nullable: false,
          nullProbability: 0
        }
      ];
      editingFieldIndex.value = 0;
    };

    watch(currentPage, () => {
      if (paginationMode.value === 'client') {
        updateCurrentPageData();
      }
    });

    watch(pageSize, () => {
      if (paginationMode.value === 'client') {
        updateCurrentPageData();
      }
    });

    onMounted(() => {
      loadMeta();
      initDefaultModel();
    });

    return {
      activeTab,
      editingFieldIndex,
      generating,
      loadingPage,
      paginationMode,
      serverTotalCount,
      generatedData,
      currentPageData,
      generateCount,
      actualGeneratedCount,
      currentPage,
      pageSize,
      seed,
      selectedTemplate,
      fieldTypes,
      formats,
      templates,
      modelForm,
      currentField,
      hasDataToDisplay,
      hasDataToExport,
      displayTotalCount,
      generateApiExample,
      pageApiExample,
      maskApiExample,
      addField,
      removeField,
      selectField,
      onTypeChange,
      getTypeIcon,
      getTypeLabel,
      randomSeed,
      formatCellValue,
      onPaginationModeChange,
      generateData,
      onPageChange,
      onPageSizeChange,
      exportJSON,
      exportCSV,
      applyTemplate,
      maskInputTab,
      maskInputJson,
      maskFields,
      maskTypes,
      maskSeed,
      masking,
      unmasking,
      maskAnalyzing,
      maskOriginalData,
      maskResultData,
      maskStatistics,
      maskOptions,
      hasMaskInputData,
      canAnalyzeMaskData,
      canExecuteMask,
      canUnmask,
      addMaskField,
      removeMaskField,
      onMaskTypeChange,
      autoDetectMaskFields,
      randomMaskSeed,
      loadSampleMaskData,
      handleFileUpload,
      analyzeMaskData,
      executeMask,
      executeUnmask,
      exportMaskJSON,
      exportMaskCSV,
      copyMaskMappings
    };
  }
});

for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component);
}

app.use(ElementPlus);
app.mount('#app');
