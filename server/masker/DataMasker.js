const RandomGenerator = require('../utils/random');
const DICTIONARIES = require('../data/dictionaries');

const FIELD_TYPES = {
  NAME: 'name',
  PHONE: 'phone',
  EMAIL: 'email',
  ID_CARD: 'idCard',
  ADDRESS: 'address',
  BANK_CARD: 'bankCard',
  NUMBER: 'number',
  DATE: 'date',
  STRING: 'string',
  ENUM: 'enum',
  CUSTOM: 'custom'
};

class DataMasker {
  constructor(seed = null, options = {}) {
    this.baseSeed = seed || Date.now();
    this.random = new RandomGenerator(this.baseSeed);
    this.mappings = {};
    this.reverseMappings = {};
    this.options = {
      preserveFormat: options.preserveFormat !== false,
      preserveStatistics: options.preserveStatistics !== false,
      caseSensitive: options.caseSensitive !== false
    };
    this.statistics = {};
  }

  setSeed(seed) {
    this.baseSeed = seed;
    this.random.setSeed(seed);
  }

  getSeed() {
    return this.baseSeed;
  }

  getMappings() {
    return { ...this.mappings };
  }

  getReverseMappings() {
    return { ...this.reverseMappings };
  }

  clearMappings() {
    this.mappings = {};
    this.reverseMappings = {};
  }

  analyze(data, fieldsConfig) {
    const stats = {};
    
    for (const fieldConfig of fieldsConfig) {
      const { name, type } = fieldConfig;
      const values = data.map(row => row[name]).filter(v => v !== null && v !== undefined);
      
      stats[name] = {
        type: type,
        count: values.length,
        nullCount: data.length - values.length,
        uniqueCount: new Set(values).size
      };

      if (type === FIELD_TYPES.NUMBER) {
        const nums = values.map(v => Number(v)).filter(v => !isNaN(v));
        if (nums.length > 0) {
          stats[name].min = Math.min(...nums);
          stats[name].max = Math.max(...nums);
          stats[name].avg = nums.reduce((a, b) => a + b, 0) / nums.length;
          stats[name].distribution = this.getNumberDistribution(nums);
        }
      } else if (type === FIELD_TYPES.DATE) {
        const dates = values.map(v => new Date(v).getTime()).filter(v => !isNaN(v));
        if (dates.length > 0) {
          stats[name].min = new Date(Math.min(...dates)).toISOString();
          stats[name].max = new Date(Math.max(...dates)).toISOString();
        }
      } else if (type === FIELD_TYPES.STRING) {
        const lengths = values.map(v => String(v).length);
        stats[name].minLength = Math.min(...lengths);
        stats[name].maxLength = Math.max(...lengths);
        stats[name].avgLength = lengths.reduce((a, b) => a + b, 0) / lengths.length;
      } else if (type === FIELD_TYPES.ENUM || type === FIELD_TYPES.CUSTOM) {
        const freq = {};
        values.forEach(v => {
          freq[v] = (freq[v] || 0) + 1;
        });
        stats[name].frequencies = freq;
      }

      if (type === FIELD_TYPES.NAME) {
        stats[name].genderDistribution = this.analyzeGenderDistribution(values);
      } else if (type === FIELD_TYPES.PHONE) {
        stats[name].carrierDistribution = this.analyzeCarrierDistribution(values);
      }
    }

    this.statistics = stats;
    return stats;
  }

  getNumberDistribution(nums, buckets = 10) {
    if (nums.length === 0) return [];
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const range = max - min || 1;
    const bucketSize = range / buckets;
    const distribution = new Array(buckets).fill(0);
    
    nums.forEach(num => {
      let bucketIndex = Math.floor((num - min) / bucketSize);
      if (bucketIndex >= buckets) bucketIndex = buckets - 1;
      distribution[bucketIndex]++;
    });

    return distribution.map(count => count / nums.length);
  }

  analyzeGenderDistribution(names) {
    let maleCount = 0;
    let femaleCount = 0;
    let unknownCount = 0;

    const maleCharSet = new Set(DICTIONARIES.maleNames.join(''));
    const femaleCharSet = new Set(DICTIONARIES.femaleNames.join(''));

    names.forEach(name => {
      const nameStr = String(name);
      let maleScore = 0;
      let femaleScore = 0;

      for (const char of nameStr) {
        if (maleCharSet.has(char)) maleScore++;
        if (femaleCharSet.has(char)) femaleScore++;
      }

      if (maleScore > femaleScore) {
        maleCount++;
      } else if (femaleScore > maleScore) {
        femaleCount++;
      } else {
        unknownCount++;
      }
    });

    const total = names.length || 1;
    return {
      male: maleCount / total,
      female: femaleCount / total,
      unknown: unknownCount / total
    };
  }

  analyzeCarrierDistribution(phones) {
    const carriers = {
      chinaMobile: 0,
      chinaUnicom: 0,
      chinaTelecom: 0,
      chinaBroadnet: 0,
      unknown: 0
    };

    const carrierMap = {};
    for (const [carrier, prefixes] of Object.entries(DICTIONARIES.phoneCarriers)) {
      prefixes.forEach(prefix => {
        carrierMap[prefix] = carrier;
      });
    }

    phones.forEach(phone => {
      const phoneStr = String(phone).replace(/\D/g, '');
      if (phoneStr.length >= 3) {
        const prefix = phoneStr.substring(0, 3);
        const carrier = carrierMap[prefix];
        if (carrier) {
          carriers[carrier]++;
        } else {
          carriers.unknown++;
        }
      } else {
        carriers.unknown++;
      }
    });

    const total = phones.length || 1;
    const result = {};
    for (const [carrier, count] of Object.entries(carriers)) {
      result[carrier] = count / total;
    }
    return result;
  }

  mask(data, fieldsConfig) {
    if (!this.statistics || Object.keys(this.statistics).length === 0) {
      this.analyze(data, fieldsConfig);
    }

    const enumPermutations = {};
    for (const fieldConfig of fieldsConfig) {
      const { name, type, config = {} } = fieldConfig;
      if ((type === FIELD_TYPES.CUSTOM || type === FIELD_TYPES.ENUM) && config.options && config.options.length > 0) {
        const values = [...new Set(data.map(row => row[name]).filter(v => v !== null && v !== undefined))];
        const options = [...config.options];
        const permutation = this.generateUniquePermutation(values, options, `${this.baseSeed}-enum-${name}`);
        enumPermutations[name] = permutation;
      }
    }

    const results = data.map((row) => {
      const maskedRow = {};

      for (const fieldConfig of fieldsConfig) {
        const { name, type, config = {} } = fieldConfig;
        const originalValue = row[name];

        if (originalValue === null || originalValue === undefined) {
          maskedRow[name] = originalValue;
          continue;
        }

        const key = `${type}:${originalValue}`;
        if (this.mappings[key] !== undefined) {
          maskedRow[name] = this.mappings[key];
          continue;
        }

        let maskedValue;
        
        if (enumPermutations[name] && enumPermutations[name][originalValue] !== undefined) {
          maskedValue = enumPermutations[name][originalValue];
        } else {
          const valueRng = new RandomGenerator(`${this.baseSeed}-${key}`);

          switch (type) {
            case FIELD_TYPES.NAME:
              maskedValue = this.maskName(originalValue, config, valueRng);
              break;
            case FIELD_TYPES.PHONE:
              maskedValue = this.maskPhone(originalValue, config, valueRng);
              break;
            case FIELD_TYPES.EMAIL:
              maskedValue = this.maskEmail(originalValue, config, valueRng);
              break;
            case FIELD_TYPES.ID_CARD:
              maskedValue = this.maskIdCard(originalValue, config, valueRng);
              break;
            case FIELD_TYPES.ADDRESS:
              maskedValue = this.maskAddress(originalValue, config, valueRng);
              break;
            case FIELD_TYPES.BANK_CARD:
              maskedValue = this.maskBankCard(originalValue, config, valueRng);
              break;
            case FIELD_TYPES.NUMBER:
              maskedValue = this.maskNumber(originalValue, config, valueRng, name);
              break;
            case FIELD_TYPES.DATE:
              maskedValue = this.maskDate(originalValue, config, valueRng, name);
              break;
            case FIELD_TYPES.STRING:
              maskedValue = this.maskString(originalValue, config, valueRng);
              break;
            case FIELD_TYPES.ENUM:
            case FIELD_TYPES.CUSTOM:
              maskedValue = this.maskCustom(originalValue, config, valueRng);
              break;
            default:
              maskedValue = originalValue;
          }
        }

        this.mappings[key] = maskedValue;
        if (!this.reverseMappings[type]) {
          this.reverseMappings[type] = {};
        }
        this.reverseMappings[type][maskedValue] = originalValue;

        maskedRow[name] = maskedValue;
      }

      return maskedRow;
    });

    return results;
  }

  generateUniquePermutation(values, options, seed) {
    const rng = new RandomGenerator(seed);
    const shuffledOptions = rng.shuffle([...options]);
    const permutation = {};
    
    values.forEach((value, index) => {
      let optionIndex = index % shuffledOptions.length;
      if (shuffledOptions[optionIndex] === value && values.length <= options.length) {
        optionIndex = (optionIndex + 1) % shuffledOptions.length;
      }
      permutation[value] = shuffledOptions[optionIndex];
    });

    return permutation;
  }

  unmask(maskedData, fieldsConfig) {
    return maskedData.map(row => {
      const unmaskedRow = {};
      for (const fieldConfig of fieldsConfig) {
        const { name, type } = fieldConfig;
        const maskedValue = row[name];

        if (maskedValue === null || maskedValue === undefined) {
          unmaskedRow[name] = maskedValue;
          continue;
        }

        const originalValue = this.reverseMappings[type]?.[maskedValue];
        unmaskedRow[name] = originalValue !== undefined ? originalValue : maskedValue;
      }
      return unmaskedRow;
    });
  }

  maskName(originalValue, config, rng) {
    const originalStr = String(originalValue);
    const preserveGender = config.preserveGender !== false;
    const preserveLength = config.preserveLength !== false;

    let gender = null;
    if (preserveGender) {
      gender = this.predictGender(originalStr);
    }

    const surname = this.extractSurname(originalStr);
    const originalGivenName = originalStr.substring(surname.length);
    const targetGivenNameLength = preserveLength ? originalGivenName.length : (rng.random() > 0.4 ? 2 : 1);
    
    const givenName = this.generateGivenName(gender, rng, targetGivenNameLength);

    const maskedSurname = this.options.preserveFormat && config.preserveSurname 
      ? surname 
      : rng.randomChoice(DICTIONARIES.surnames);

    return maskedSurname + givenName;
  }

  predictGender(name) {
    const maleCharSet = new Set(DICTIONARIES.maleNames.join(''));
    const femaleCharSet = new Set(DICTIONARIES.femaleNames.join(''));
    
    const surname = this.extractSurname(name);
    const givenName = name.substring(surname.length);
    
    let maleScore = 0;
    let femaleScore = 0;

    for (const char of givenName) {
      if (maleCharSet.has(char)) maleScore++;
      if (femaleCharSet.has(char)) femaleScore++;
    }

    if (maleScore > 0 && maleScore >= femaleScore) return 'male';
    if (femaleScore > 0 && femaleScore >= maleScore) return 'female';
    return 'unknown';
  }

  extractSurname(name) {
    if (!name || name.length < 2) return '';
    const twoCharSurnames = ['欧阳', '太史', '端木', '上官', '司马', '东方', '独孤', '南宫', '万俟', '闻人', '夏侯', '诸葛', '尉迟', '公羊', '赫连', '澹台', '皇甫', '宗政', '濮阳', '公冶', '申屠', '公孙', '仲孙', '轩辕', '令狐', '钟离', '宇文', '长孙', '慕容', '鲜于', '闾丘', '司徒', '司空'];
    if (name.length >= 2 && twoCharSurnames.includes(name.substring(0, 2))) {
      return name.substring(0, 2);
    }
    return name.substring(0, 1);
  }

  generateGivenName(gender, rng, targetLength = null) {
    let namePool;
    if (gender === 'male') {
      namePool = DICTIONARIES.maleNames;
    } else if (gender === 'female') {
      namePool = DICTIONARIES.femaleNames;
    } else {
      namePool = DICTIONARIES.names;
    }

    const singleCharNames = namePool.filter(n => n.length === 1);
    
    if (singleCharNames.length === 0) {
      const chars = [...new Set(namePool.join('').split(''))];
      return chars[rng.randomInt(0, chars.length - 1)];
    }

    const length = targetLength !== null ? targetLength : (rng.random() > 0.4 ? 2 : 1);
    
    if (length <= 1) {
      return rng.randomChoice(singleCharNames);
    } else {
      const first = rng.randomChoice(singleCharNames);
      let second = rng.randomChoice(singleCharNames);
      let attempts = 0;
      while (second === first && attempts < 5) {
        second = rng.randomChoice(singleCharNames);
        attempts++;
      }
      return first + second;
    }
  }

  maskPhone(originalValue, config, rng) {
    const originalStr = String(originalValue).replace(/\D/g, '');
    
    if (originalStr.length < 3) {
      return this.generatePhone(rng);
    }

    const originalPrefix = originalStr.substring(0, 3);
    const suffix = originalStr.substring(3);

    const carrier = this.getPhoneCarrier(originalPrefix);
    const prefixPool = DICTIONARIES.phoneCarriers[carrier] || DICTIONARIES.phonePrefixes;
    const newPrefix = rng.randomChoice(prefixPool);

    if (config.preserveSuffix && config.preserveSuffixPattern) {
      const maskedSuffix = this.maskSuffixPattern(suffix, rng);
      return newPrefix + maskedSuffix;
    }

    const maskedSuffix = this.generateRandomDigits(suffix.length, rng);
    return newPrefix + maskedSuffix;
  }

  getPhoneCarrier(prefix) {
    for (const [carrier, prefixes] of Object.entries(DICTIONARIES.phoneCarriers)) {
      if (prefixes.includes(prefix)) {
        return carrier;
      }
    }
    return 'unknown';
  }

  maskSuffixPattern(suffix, rng) {
    return suffix.split('').map(char => {
      if (/\d/.test(char)) {
        return rng.randomInt(0, 9).toString();
      }
      return char;
    }).join('');
  }

  generatePhone(rng) {
    const prefix = rng.randomChoice(DICTIONARIES.phonePrefixes);
    const suffix = this.generateRandomDigits(8, rng);
    return prefix + suffix;
  }

  generateRandomDigits(length, rng) {
    let result = '';
    for (let i = 0; i < length; i++) {
      result += rng.randomInt(0, 9);
    }
    return result;
  }

  maskEmail(originalValue, config, rng) {
    const originalStr = String(originalValue);
    const atIndex = originalStr.indexOf('@');
    
    if (atIndex === -1) {
      return this.generateEmail(rng);
    }

    const username = originalStr.substring(0, atIndex);
    const domain = originalStr.substring(atIndex + 1);

    const maskedUsername = config.preserveUsernameLength
      ? this.maskStringFixedLength(username, rng)
      : this.generateUsername(rng);

    const maskedDomain = config.preserveDomain
      ? domain
      : rng.randomChoice(DICTIONARIES.emailDomains);

    return maskedUsername + '@' + maskedDomain;
  }

  maskStringFixedLength(str, rng) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    return str.split('').map(char => {
      if (/[a-zA-Z0-9]/.test(char)) {
        return chars[rng.randomInt(0, chars.length - 1)];
      }
      return char;
    }).join('');
  }

  generateUsername(rng) {
    const prefix = rng.randomChoice(DICTIONARIES.englishFirst).toLowerCase();
    const suffix = rng.randomInt(100, 9999);
    return prefix + suffix;
  }

  generateEmail(rng) {
    return this.generateUsername(rng) + '@' + rng.randomChoice(DICTIONARIES.emailDomains);
  }

  maskIdCard(originalValue, config, rng) {
    const originalStr = String(originalValue).replace(/\D/g, '');
    
    if (originalStr.length !== 18) {
      return this.generateIdCard(rng);
    }

    const regionCode = originalStr.substring(0, 6);
    const birthday = originalStr.substring(6, 14);
    const sequence = originalStr.substring(14, 17);
    const checkCode = originalStr.substring(17);

    const maskedRegion = config.preserveRegion
      ? regionCode
      : rng.randomChoice(DICTIONARIES.areaCodes);

    const maskedBirthday = config.preserveBirthday
      ? birthday
      : this.generateRandomBirthday(rng);

    const maskedSequence = rng.randomInt(100, 999).toString();

    const id17 = maskedRegion + maskedBirthday + maskedSequence;
    const newCheckCode = this.calculateIdCardCheckCode(id17);

    return id17 + newCheckCode;
  }

  generateRandomBirthday(rng) {
    const year = rng.randomInt(1950, 2005);
    const month = String(rng.randomInt(1, 12)).padStart(2, '0');
    const day = String(rng.randomInt(1, 28)).padStart(2, '0');
    return `${year}${month}${day}`;
  }

  generateIdCard(rng) {
    const areaCode = rng.randomChoice(DICTIONARIES.areaCodes);
    const birthday = this.generateRandomBirthday(rng);
    const sequence = rng.randomInt(100, 999).toString();
    const id17 = areaCode + birthday + sequence;
    const checkCode = this.calculateIdCardCheckCode(id17);
    return id17 + checkCode;
  }

  calculateIdCardCheckCode(id17) {
    const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    const checkCodes = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
    let sum = 0;
    for (let i = 0; i < 17; i++) {
      sum += parseInt(id17[i]) * weights[i];
    }
    return checkCodes[sum % 11];
  }

  maskAddress(originalValue, config, rng) {
    const originalStr = String(originalValue);
    
    const province = rng.randomChoice(DICTIONARIES.provinces);
    const city = rng.randomChoice(DICTIONARIES.cities);
    const district = rng.randomChoice(DICTIONARIES.districts);
    const street = rng.randomChoice(DICTIONARIES.streets);
    const number = rng.randomInt(1, 999);

    return province + city + district + street + number + '号';
  }

  maskBankCard(originalValue, config, rng) {
    const originalStr = String(originalValue).replace(/\D/g, '');
    const length = originalStr.length;

    const masked = this.generateRandomDigits(length, rng);
    
    if (config.addLuhnCheck && length >= 2) {
      const prefix = masked.substring(0, length - 1);
      const checkDigit = this.calculateLuhnCheckDigit(prefix);
      return prefix + checkDigit;
    }

    return masked;
  }

  calculateLuhnCheckDigit(numberStr) {
    let sum = 0;
    let isEven = true;
    for (let i = numberStr.length - 1; i >= 0; i--) {
      let digit = parseInt(numberStr[i]);
      if (isEven) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      isEven = !isEven;
    }
    return (10 - (sum % 10)) % 10;
  }

  maskNumber(originalValue, config, rng, fieldName) {
    const num = Number(originalValue);
    if (isNaN(num)) return originalValue;

    if (this.options.preserveStatistics && this.statistics[fieldName]?.distribution) {
      return this.generateNumberFromDistribution(fieldName, rng);
    }

    const noise = config.noise || 0.1;
    const range = num * noise;
    const delta = rng.randomFloat(-range, range, config.decimal || 2);
    
    return Number((num + delta).toFixed(config.decimal || 2));
  }

  generateNumberFromDistribution(fieldName, rng) {
    const stats = this.statistics[fieldName];
    if (!stats || !stats.distribution) return 0;

    const rand = rng.random();
    let cumulative = 0;
    let bucketIndex = 0;
    for (let i = 0; i < stats.distribution.length; i++) {
      cumulative += stats.distribution[i];
      if (rand <= cumulative) {
        bucketIndex = i;
        break;
      }
    }

    const min = stats.min;
    const max = stats.max;
    const range = max - min || 1;
    const buckets = stats.distribution.length;
    const bucketSize = range / buckets;
    const bucketMin = min + bucketIndex * bucketSize;
    const bucketMax = bucketMin + bucketSize;

    return rng.randomFloat(bucketMin, bucketMax, 2);
  }

  maskDate(originalValue, config, rng, fieldName) {
    const date = new Date(originalValue);
    if (isNaN(date.getTime())) return originalValue;

    if (this.options.preserveStatistics && this.statistics[fieldName]) {
      return this.generateDateFromRange(fieldName, rng, config.format);
    }

    const noiseDays = config.noiseDays || 30;
    const deltaDays = rng.randomInt(-noiseDays, noiseDays);
    date.setDate(date.getDate() + deltaDays);

    return config.format ? this.formatDate(date, config.format) : date.toISOString();
  }

  generateDateFromRange(fieldName, rng, format) {
    const stats = this.statistics[fieldName];
    if (!stats || !stats.min || !stats.max) {
      return new Date().toISOString();
    }

    const minDate = new Date(stats.min).getTime();
    const maxDate = new Date(stats.max).getTime();
    const randomTime = rng.randomInt(minDate, maxDate);
    const date = new Date(randomTime);

    return format ? this.formatDate(date, format) : date.toISOString();
  }

  formatDate(date, format) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');

    return format
      .replace(/YYYY/g, year)
      .replace(/MM/g, month)
      .replace(/DD/g, day)
      .replace(/HH/g, hours)
      .replace(/mm/g, minutes)
      .replace(/ss/g, seconds);
  }

  maskString(originalValue, config, rng) {
    const originalStr = String(originalValue);
    const length = originalStr.length;

    if (config.pattern) {
      return this.generateFromPattern(config.pattern, rng);
    }

    if (this.options.preserveFormat) {
      return this.maskStringPreservingFormat(originalStr, rng);
    }

    return this.generateRandomString(
      config.minLength || Math.max(1, length - 5),
      config.maxLength || length + 5,
      rng
    );
  }

  maskStringPreservingFormat(str, rng) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return str.split('').map(char => {
      if (/[A-Z]/.test(char)) {
        return chars[rng.randomInt(0, 25)];
      } else if (/[a-z]/.test(char)) {
        return chars[rng.randomInt(26, 51)];
      } else if (/\d/.test(char)) {
        return chars[rng.randomInt(52, 61)];
      }
      return char;
    }).join('');
  }

  generateRandomString(minLength, maxLength, rng) {
    const length = rng.randomInt(minLength, maxLength);
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += chars[rng.randomInt(0, chars.length - 1)];
    }
    return result;
  }

  maskCustom(originalValue, config, rng) {
    if (config.maskFunction) {
      return config.maskFunction(originalValue, rng, this);
    }

    if (config.pattern) {
      return this.generateFromPattern(config.pattern, rng);
    }

    if (config.options && config.options.length > 0) {
      const options = config.options;
      const originalIndex = options.indexOf(originalValue);
      
      if (originalIndex !== -1 && config.preservePosition !== false) {
        let newIndex = (originalIndex + rng.randomInt(1, options.length - 1)) % options.length;
        if (newIndex === originalIndex && options.length > 1) {
          newIndex = (newIndex + 1) % options.length;
        }
        return options[newIndex];
      }
      
      return rng.randomWeightedChoice(config.options, config.weights);
    }

    return this.maskString(originalValue, config, rng);
  }

  generateFromPattern(pattern, rng) {
    let result = '';
    let i = 0;
    while (i < pattern.length) {
      const char = pattern[i];

      if (char === '\\' && i + 1 < pattern.length) {
        result += pattern[i + 1];
        i += 2;
        continue;
      }

      if (char === '[') {
        const endIndex = pattern.indexOf(']', i);
        if (endIndex !== -1) {
          const charClass = pattern.substring(i + 1, endIndex);
          result += this.generateFromCharClass(charClass, rng);
          i = endIndex + 1;
          continue;
        }
      }

      if (char === '{') {
        const endIndex = pattern.indexOf('}', i);
        if (endIndex !== -1) {
          const quantifier = pattern.substring(i + 1, endIndex);
          const prevChar = result[result.length - 1] || 'x';
          result = result.slice(0, -1);

          const range = quantifier.split(',');
          const min = parseInt(range[0]) || 1;
          const max = parseInt(range[1]) || min;
          const count = rng.randomInt(min, max);

          for (let j = 0; j < count; j++) {
            result += prevChar;
          }
          i = endIndex + 1;
          continue;
        }
      }

      if (char === 'd') {
        result += rng.randomInt(0, 9);
      } else if (char === 'w') {
        const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
        result += chars[rng.randomInt(0, chars.length - 1)];
      } else if (char === 'W') {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        result += chars[rng.randomInt(0, chars.length - 1)];
      } else if (char === 'c') {
        const chars = 'abcdefghijklmnopqrstuvwxyz';
        result += chars[rng.randomInt(0, chars.length - 1)];
      } else if (char === 'C') {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        result += chars[rng.randomInt(0, chars.length - 1)];
      } else if (char === 's') {
        result += ' ';
      } else if (char === 'x') {
        const chars = '0123456789abcdef';
        result += chars[rng.randomInt(0, chars.length - 1)];
      } else if (char === 'X') {
        const chars = '0123456789ABCDEF';
        result += chars[rng.randomInt(0, chars.length - 1)];
      } else {
        result += char;
      }

      i++;
    }

    return result;
  }

  generateFromCharClass(charClass, rng) {
    let chars = '';

    let i = 0;
    while (i < charClass.length) {
      if (charClass[i] === '-' && i > 0 && i < charClass.length - 1) {
        const start = charClass[i - 1];
        const end = charClass[i + 1];
        for (let c = start.charCodeAt(0); c <= end.charCodeAt(0); c++) {
          chars += String.fromCharCode(c);
        }
        i += 3;
      } else {
        chars += charClass[i];
        i++;
      }
    }

    if (chars.length === 0) {
      return 'x';
    }

    return chars[rng.randomInt(0, chars.length - 1)];
  }
}

DataMasker.FIELD_TYPES = FIELD_TYPES;

module.exports = DataMasker;
