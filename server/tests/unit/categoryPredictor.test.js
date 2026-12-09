import { describe, expect, it } from 'vitest';
import {
  buildCategoryHistoryIndex,
  extractMerchantTokens,
  predictCategory,
} from '../../src/modules/categories/categoryPredictor.js';

const CATEGORIES = [
  { id: 'c_housing', name: 'Housing', type: 'expense' },
  { id: 'c_groceries', name: 'Groceries', type: 'expense' },
  { id: 'c_dining', name: 'Dining', type: 'expense' },
  { id: 'c_transport', name: 'Transport', type: 'expense' },
  { id: 'c_utilities', name: 'Utilities', type: 'expense' },
  { id: 'c_car', name: 'Car', type: 'expense' },
  { id: 'c_other_exp', name: 'Other', type: 'expense' },
  { id: 'c_salary', name: 'Salary', type: 'income' },
  { id: 'c_other_inc', name: 'Other Income', type: 'income' },
];

describe('categoryPredictor', () => {
  it('extracts meaningful merchant tokens and strips UPI/bank noise', () => {
    const tokens = extractMerchantTokens(
      'WDL TFR UPI/DR/203602462971/DUDEKULA/UTIB/9353878316/NO R 0097695162091 AT 07713 LODHAN'
    );
    expect(tokens).toContain('dudekula');
    expect(tokens).toContain('lodhan');
    expect(tokens).not.toContain('upi');
    expect(tokens).not.toContain('utib');
    expect(tokens).not.toContain('wdl');
  });

  it('uses majority vote for exact history and token similarity for variant UPI narrations', () => {
    const history = [
      { description: 'WDL TFR UPI/DR/1111/DUDEKULA/UTIB/NO R', type: 'expense', categoryId: 'c_groceries' },
      { description: 'WDL TFR UPI/DR/2222/DUDEKULA/SBIN/NO R', type: 'expense', categoryId: 'c_groceries' },
      { description: 'WDL TFR UPI/DR/3333/DUDEKULA/HDFC/NO R', type: 'expense', categoryId: 'c_dining' },
    ];
    const historyIndex = buildCategoryHistoryIndex(history);

    // Token-level match across different bank codes (ICIC vs UTIB/SBIN)
    const pred = predictCategory(
      'WDL TFR UPI/DR/9999/DUDEKULA/ICIC/PAID',
      'expense',
      CATEGORIES,
      { historyIndex }
    );
    expect(pred.category?.id).toBe('c_groceries');
    expect(pred.matchReason).toBe('history');
    expect(pred.confidence).toBe('high');
  });

  it('avoids false substring matches on short category names like Car in Credit Card', () => {
    const pred = predictCategory('CREDIT CARD BILL PAYMENT', 'expense', CATEGORIES);
    expect(pred.category?.id).not.toBe('c_car');

    const exactCar = predictCategory('CAR WASH SERVICE', 'expense', CATEGORIES);
    expect(exactCar.category?.id).toBe('c_car');
    expect(exactCar.matchReason).toBe('category_name');
  });

  it('predicts SBI recharge/grocery/refund patterns accurately', () => {
    expect(
      predictCategory('WDL TFR UPI/DR/2224/BHIM/ICIC/bhimrechar', 'expense', CATEGORIES).category?.id
    ).toBe('c_utilities');
    expect(
      predictCategory('WDL TFR UPI/DR/1058/ZEPTOKK/NO R', 'expense', CATEGORIES).category?.id
    ).toBe('c_groceries');
    expect(
      predictCategory('DEP TFR CASHBACK REWARD', 'income', CATEGORIES).category?.id
    ).toBe('c_other_inc');
  });
});
