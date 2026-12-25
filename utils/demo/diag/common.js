// utils/demo/diag/common.js —— 诊断纯函数镜像的本地依赖单源（仅示范店本机使用）
const indicatorRef = require('./cx_indicatorRef');
const diagnosisEngine = require('./cx_diagnosisEngine');
module.exports = {
  indicatorRef: indicatorRef,
  diagnosisEngine: diagnosisEngine,
  evaluateDiagnosis: diagnosisEngine.evaluateDiagnosis,
};
