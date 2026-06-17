const DataMasker = require('./server/masker/DataMasker');

const testData = [
  { name: '张三', phone: '13800138000', age: 25, gender: '男' },
  { name: '李四', phone: '13900139000', age: 30, gender: '男' },
  { name: '王芳', phone: '18612345678', age: 28, gender: '女' },
  { name: '李娜', phone: '13087654321', age: 26, gender: '女' },
  { name: '张伟', phone: '13311112222', age: 35, gender: '男' }
];

const fieldsConfig = [
  { name: 'name', type: 'name', config: { preserveGender: true, preserveSurname: false } },
  { name: 'phone', type: 'phone', config: { preserveSuffixPattern: false } },
  { name: 'age', type: 'number', config: { noise: 0.1, decimal: 0 } },
  { name: 'gender', type: 'enum', config: { options: ['男', '女', '未知'], weights: [0.48, 0.48, 0.04] } }
];

console.log('=== 数据脱敏测试 ===\n');

const masker = new DataMasker(12345, {
  preserveStatistics: true,
  preserveFormat: true
});

console.log('原始数据:');
console.table(testData);

console.log('\n--- 分析数据 ---');
const stats = masker.analyze(testData, fieldsConfig);
console.log('统计信息:', JSON.stringify(stats, null, 2));

console.log('\n--- 执行脱敏 ---');
const maskedData = masker.mask(testData, fieldsConfig);
console.log('\n脱敏后数据:');
console.table(maskedData);

console.log('\n--- 映射表 ---');
console.log('正向映射:', JSON.stringify(masker.getMappings(), null, 2));
console.log('\n反向映射:', JSON.stringify(masker.getReverseMappings(), null, 2));

console.log('\n--- 验证可逆性 ---');
const unmaskedData = masker.unmask(maskedData, fieldsConfig);
console.log('\n还原后数据:');
console.table(unmaskedData);

console.log('\n--- 验证数据一致性 ---');
let isConsistent = true;
for (let i = 0; i < testData.length; i++) {
  for (const field of fieldsConfig) {
    const original = testData[i][field.name];
    const unmasked = unmaskedData[i][field.name];
    if (original !== unmasked) {
      console.log(`不一致: 行${i+1}, 字段${field.name}: 原始=${original}, 还原=${unmasked}`);
      isConsistent = false;
    }
  }
}
console.log(isConsistent ? '✓ 所有数据还原一致！' : '✗ 存在数据不一致！');

console.log('\n--- 验证性别保持 ---');
const nameField = fieldsConfig.find(f => f.name === 'name');
if (nameField?.config?.preserveGender) {
  console.log('已启用性别保持功能');
  testData.forEach((row, i) => {
    console.log(`  ${row.name}(${row.gender}) → ${maskedData[i].name}`);
  });
}

console.log('\n--- 验证运营商保持 ---');
const phoneField = fieldsConfig.find(f => f.name === 'phone');
testData.forEach((row, i) => {
  const originalPrefix = row.phone.substring(0, 3);
  const maskedPrefix = maskedData[i].phone.substring(0, 3);
  console.log(`  ${row.phone}(${originalPrefix}) → ${maskedData[i].phone}(${maskedPrefix})`);
});
