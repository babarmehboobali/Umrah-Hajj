import { ld } from '@/theme/lightAware';
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Alert,
  Linking,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMoneyStore } from '@/store/useMoneyStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import {
  BAKED_RATES_AS_OF,
  SUPPORTED_CURRENCIES,
  convertCurrency,
  getEffectiveSarRate,
  calculateBalances,
  calculateSettlements,
  type SplitMode,
} from '@/engines/moneyEngine';
import { ATM_EXCHANGE_POINTS, type AtmExchangePoint } from '@/data/atmLocations';
import { appLocale } from '@/i18n/appLocale';

type MoneyTab = 'converter' | 'splitter' | 'atms';

export default function MoneyToolsModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const dict = strings as unknown as Record<string, string>;
  const rtl = isRtlLanguage(language);

  const [activeTab, setActiveTab] = useState<MoneyTab>('converter');

  // Store state
  const {
    fromCurrency,
    toCurrency,
    customRates,
    people,
    expenses,
    setPair,
    setCustomRate,
    resetCustomRate,
    addPerson,
    removePerson,
    addExpense,
    removeExpense,
    clearExpenses,
  } = useMoneyStore();

  // Converter local state
  const [amountInput, setAmountInput] = useState('100');
  const [customRateInput, setCustomRateInput] = useState('');

  // Splitter local state
  const [newPersonName, setNewPersonName] = useState('');
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCurrency, setExpCurrency] = useState('SAR');
  const [paidById, setPaidById] = useState(people[0]?.id ?? 'person_me');
  const [splitMode, setSplitMode] = useState<SplitMode>('equal');
  const [customSharesInput, setCustomSharesInput] = useState<Record<string, string>>({});

  // ATM city filter
  const [atmCity, setAtmCity] = useState<'all' | 'makkah' | 'madinah'>('all');

  const parsedAmount = Number.parseFloat(amountInput);
  const safeAmount = Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : 0;

  const convertedValue = useMemo(() => {
    try {
      return convertCurrency(safeAmount, fromCurrency, toCurrency, customRates);
    } catch {
      return 0;
    }
  }, [safeAmount, fromCurrency, toCurrency, customRates]);

  const targetCurrencyForOverride = toCurrency !== 'SAR' ? toCurrency : fromCurrency;
  const effectiveSarRate = useMemo(() => {
    try {
      return getEffectiveSarRate(targetCurrencyForOverride, customRates);
    } catch {
      return 1;
    }
  }, [targetCurrencyForOverride, customRates]);

  const handleApplyCustomRate = () => {
    const val = Number.parseFloat(customRateInput);
    if (!Number.isFinite(val) || val <= 0 || targetCurrencyForOverride === 'SAR') {
      Alert.alert(
        dict.moneyTitle ?? 'Pilgrim Money Tools',
        dict.moneyInvalidRate ?? 'Enter a valid rate greater than 0.'
      );
      return;
    }
    setCustomRate(targetCurrencyForOverride, val);
    setCustomRateInput('');
  };

  const handleAddPerson = () => {
    const added = addPerson(newPersonName);
    if (added) {
      setNewPersonName('');
      if (!paidById) setPaidById(added.id);
    }
  };

  const handleAddExpense = () => {
    const num = Number.parseFloat(expAmount);
    if (!Number.isFinite(num) || num <= 0) {
      Alert.alert(
        dict.moneySplitterTab ?? 'Expense Splitter',
        dict.moneyInvalidAmount ?? 'Enter an expense amount greater than 0.'
      );
      return;
    }
    const validPayer = people.some((p) => p.id === paidById) ? paidById : people[0]?.id;
    if (!validPayer) return;

    const amountInSar = convertCurrency(num, expCurrency, 'SAR', customRates);
    const customShares: Record<string, number> = {};
    if (splitMode === 'custom') {
      for (const p of people) {
        const shareNum = Number.parseFloat(customSharesInput[p.id] ?? '0');
        if (Number.isFinite(shareNum) && shareNum > 0) {
          customShares[p.id] = shareNum;
        }
      }
    }

    addExpense({
      id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: expTitle.trim() || (dict.moneyDefaultExpenseTitle ?? 'Group expense'),
      amount: num,
      currency: expCurrency,
      amountInSar,
      paidById: validPayer,
      splitMode,
      participantIds: people.map((p) => p.id),
      customShares: splitMode === 'custom' ? customShares : undefined,
      createdAtMs: Date.now(),
    });

    setExpTitle('');
    setExpAmount('');
    setCustomSharesInput({});
  };

  const balances = useMemo(
    () => calculateBalances(people, expenses, customRates),
    [people, expenses, customRates]
  );

  const settlements = useMemo(() => calculateSettlements(balances), [balances]);

  const openAtmInMaps = async (point: AtmExchangePoint) => {
    const label = encodeURIComponent(point.name);
    const url =
      Platform.OS === 'ios'
        ? `maps://?q=${label}&ll=${point.latitude},${point.longitude}`
        : `geo:${point.latitude},${point.longitude}?q=${point.latitude},${point.longitude}(${label})`;
    try {
      if (await Linking.canOpenURL(url)) {
        await Linking.openURL(url);
      }
    } catch {
      // Ignore if map handler unavailable
    }
  };

  const visibleAtms = ATM_EXCHANGE_POINTS.filter(
    (p) => atmCity === 'all' || p.city === atmCity
  );

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* Top bar */}
        <View style={[styles.headerRow, rtl && styles.rowRtl]}>
          <Text style={styles.title} accessibilityRole="header">
            {dict.moneyTitle ?? 'Pilgrim Money Tools'}
          </Text>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={dict.done ?? 'Done'}
          >
            <Text style={styles.closeTxt}>{dict.done ?? 'Done'}</Text>
          </TouchableOpacity>
        </View>

        {/* Sub-navigation tabs */}
        <View style={[styles.tabRow, rtl && styles.rowRtl]}>
          {(
            [
              { id: 'converter', label: dict.moneyConverterTab ?? 'Converter' },
              { id: 'splitter', label: dict.moneySplitterTab ?? 'Split Bills' },
              { id: 'atms', label: dict.moneyAtmTab ?? 'ATMs & Exchange' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
                onPress={() => setActiveTab(tab.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.tabTxt, active && styles.tabTxtActive]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* TAB 1: CURRENCY CONVERTER */}
        {activeTab === 'converter' && (
          <>
            <View style={styles.noticeBox}>
              <Ionicons name="time-outline" size={18} color={PlatinumTheme.colors.cyan} />
              <Text style={styles.noticeTxt}>
                {`${dict.moneyRatesAsOfPrefix ?? 'Rates as of'} ${BAKED_RATES_AS_OF} — ${
                  dict.moneyRatesNotLive ?? 'not live. You can type a custom rate below.'
                }`}
              </Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.label}>{dict.moneyAmountLabel ?? 'Amount'}</Text>
              <TextInput
                style={[styles.amountInput, rtl && styles.inputRtl]}
                keyboardType="decimal-pad"
                value={amountInput}
                onChangeText={setAmountInput}
                placeholder="100"
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                accessibilityLabel={dict.moneyAmountLabel ?? 'Amount'}
              />

              <Text style={styles.label}>{dict.moneyFromLabel ?? 'From currency'}</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.currencyScroll, rtl && styles.rowRtl]}
              >
                {SUPPORTED_CURRENCIES.map((c) => {
                  const active = fromCurrency === c.code;
                  return (
                    <TouchableOpacity
                      key={`from_${c.code}`}
                      style={[styles.currChip, active && styles.currChipActive]}
                      onPress={() => setPair(c.code, toCurrency)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.currChipTxt, active && styles.currChipTxtActive]}>
                        {c.code}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={styles.swapRow}>
                <TouchableOpacity
                  style={styles.swapBtn}
                  onPress={() => setPair(toCurrency, fromCurrency)}
                  accessibilityRole="button"
                  accessibilityLabel={dict.moneySwapBtn ?? 'Swap currencies'}
                >
                  <Ionicons name="swap-vertical" size={20} color={PlatinumTheme.colors.gold} />
                  <Text style={styles.swapBtnTxt}>{dict.moneySwapBtn ?? 'Swap'}</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>{dict.moneyToLabel ?? 'To currency'}</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.currencyScroll, rtl && styles.rowRtl]}
              >
                {SUPPORTED_CURRENCIES.map((c) => {
                  const active = toCurrency === c.code;
                  return (
                    <TouchableOpacity
                      key={`to_${c.code}`}
                      style={[styles.currChip, active && styles.currChipActive]}
                      onPress={() => setPair(fromCurrency, c.code)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.currChipTxt, active && styles.currChipTxtActive]}>
                        {c.code}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={styles.resultBox}>
                <Text style={styles.resultSub}>
                  {`${safeAmount.toFixed(2)} ${fromCurrency} =`}
                </Text>
                <Text style={styles.resultMain}>
                  {`${convertedValue.toLocaleString(appLocale(), {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })} ${toCurrency}`}
                </Text>
              </View>
            </View>

            {/* Custom rate override */}
            {targetCurrencyForOverride !== 'SAR' && (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>
                  {`${dict.moneyCustomRateTitle ?? 'Custom Rate'} (1 SAR = ${effectiveSarRate} ${targetCurrencyForOverride})`}
                </Text>
                {customRates[targetCurrencyForOverride] !== undefined && (
                  <Text style={styles.customActiveTag}>
                    {dict.moneyCustomRateActive ?? 'Using your saved custom rate'}
                  </Text>
                )}
                <View style={[styles.inlineRow, rtl && styles.rowRtl]}>
                  <TextInput
                    style={[styles.input, { flex: 1 }, rtl && styles.inputRtl]}
                    keyboardType="decimal-pad"
                    placeholder={strings.moneyCustomRatePlaceholder.replace('{currency}', targetCurrencyForOverride)}
                    placeholderTextColor={PlatinumTheme.colors.textMuted}
                    value={customRateInput}
                    onChangeText={setCustomRateInput}
                  />
                  <TouchableOpacity
                    style={styles.smallGoldBtn}
                    onPress={handleApplyCustomRate}
                    accessibilityRole="button"
                  >
                    <Text style={styles.smallGoldBtnTxt}>{dict.save ?? 'Save'}</Text>
                  </TouchableOpacity>
                  {customRates[targetCurrencyForOverride] !== undefined && (
                    <TouchableOpacity
                      style={styles.resetBtn}
                      onPress={() => resetCustomRate(targetCurrencyForOverride)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.resetBtnTxt}>{dict.reset ?? 'Reset'}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}
          </>
        )}

        {/* TAB 2: GROUP EXPENSE SPLITTER */}
        {activeTab === 'splitter' && (
          <>
            {/* Group People */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>
                {dict.moneyPeopleTitle ?? 'Group Members'}
              </Text>
              <View style={[styles.inlineRow, rtl && styles.rowRtl]}>
                <TextInput
                  style={[styles.input, { flex: 1 }, rtl && styles.inputRtl]}
                  placeholder={dict.moneyPersonPlaceholder ?? 'Add person name'}
                  placeholderTextColor={PlatinumTheme.colors.textMuted}
                  value={newPersonName}
                  onChangeText={setNewPersonName}
                />
                <TouchableOpacity
                  style={styles.smallGoldBtn}
                  onPress={handleAddPerson}
                  accessibilityRole="button"
                >
                  <Text style={styles.smallGoldBtnTxt}>{dict.add ?? 'Add'}</Text>
                </TouchableOpacity>
              </View>

              <View style={[styles.peopleWrap, rtl && styles.rowRtl]}>
                {people.map((person) => (
                  <View key={person.id} style={styles.personPill}>
                    <Text style={styles.personPillTxt}>{person.name}</Text>
                    {people.length > 1 && (
                      <TouchableOpacity
                        style={styles.personRemoveHit}
                        onPress={() => removePerson(person.id)}
                        accessibilityRole="button"
                        accessibilityLabel={strings.moneyRemovePersonLabel.replace('{name}', person.name)}
                      >
                        <Ionicons name="close-circle" size={18} color={ld('#FCA5A5', '#800404')} />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </View>
            </View>

            {/* Add Expense */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>
                {dict.moneyAddExpenseTitle ?? 'Add Expense'}
              </Text>
              <TextInput
                style={[styles.input, rtl && styles.inputRtl]}
                placeholder={dict.moneyExpenseDescPlaceholder ?? 'What was paid for? (e.g. Taxi, Meal)'}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                value={expTitle}
                onChangeText={setExpTitle}
              />

              <View style={[styles.inlineRow, rtl && styles.rowRtl]}>
                <TextInput
                  style={[styles.input, { flex: 1 }, rtl && styles.inputRtl]}
                  keyboardType="decimal-pad"
                  placeholder={dict.moneyAmountLabel ?? 'Amount'}
                  placeholderTextColor={PlatinumTheme.colors.textMuted}
                  value={expAmount}
                  onChangeText={setExpAmount}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ maxWidth: 160 }}
                  contentContainerStyle={{ gap: 6 }}
                >
                  {['SAR', 'USD', 'EUR', 'GBP', 'PKR', 'INR', 'IDR', 'MYR'].map((code) => (
                    <TouchableOpacity
                      key={`exp_c_${code}`}
                      style={[styles.currChip, expCurrency === code && styles.currChipActive]}
                      onPress={() => setExpCurrency(code)}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.currChipTxt,
                          expCurrency === code && styles.currChipTxtActive,
                        ]}
                      >
                        {code}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              <Text style={styles.label}>{dict.moneyPaidByLabel ?? 'Paid by'}</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.currencyScroll, rtl && styles.rowRtl]}
              >
                {people.map((p) => {
                  const active = paidById === p.id;
                  return (
                    <TouchableOpacity
                      key={`payer_${p.id}`}
                      style={[styles.currChip, active && styles.currChipActive]}
                      onPress={() => setPaidById(p.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.currChipTxt, active && styles.currChipTxtActive]}>
                        {p.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Split mode toggle */}
              <View style={[styles.inlineRow, rtl && styles.rowRtl]}>
                <TouchableOpacity
                  style={[styles.modeBtn, splitMode === 'equal' && styles.modeBtnActive]}
                  onPress={() => setSplitMode('equal')}
                  accessibilityRole="button"
                >
                  <Text
                    style={[styles.modeBtnTxt, splitMode === 'equal' && styles.modeBtnTxtActive]}
                  >
                    {dict.moneySplitEqual ?? 'Split equally'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modeBtn, splitMode === 'custom' && styles.modeBtnActive]}
                  onPress={() => setSplitMode('custom')}
                  accessibilityRole="button"
                >
                  <Text
                    style={[styles.modeBtnTxt, splitMode === 'custom' && styles.modeBtnTxtActive]}
                  >
                    {dict.moneySplitCustom ?? 'Custom shares'}
                  </Text>
                </TouchableOpacity>
              </View>

              {splitMode === 'custom' && (
                <View style={{ gap: 8 }}>
                  {people.map((p) => (
                    <View key={`share_${p.id}`} style={[styles.inlineRow, rtl && styles.rowRtl]}>
                      <Text style={styles.sharePersonName}>{p.name}</Text>
                      <TextInput
                        style={[styles.input, { width: 120 }, rtl && styles.inputRtl]}
                        keyboardType="decimal-pad"
                        placeholder="0.00"
                        placeholderTextColor={PlatinumTheme.colors.textMuted}
                        value={customSharesInput[p.id] ?? ''}
                        onChangeText={(txt) =>
                          setCustomSharesInput((prev) => ({ ...prev, [p.id]: txt }))
                        }
                      />
                    </View>
                  ))}
                </View>
              )}

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleAddExpense}
                accessibilityRole="button"
              >
                <Text style={styles.primaryBtnTxt}>
                  {dict.moneySaveExpenseBtn ?? 'Add Expense'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Balances & Settle-up */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>
                {dict.moneySettleUpTitle ?? 'Balances & Settle-Up (SAR)'}
              </Text>
              {balances.map((b) => (
                <View key={`bal_${b.personId}`} style={[styles.balanceRow, rtl && styles.rowRtl]}>
                  <Text style={styles.balanceName}>{b.name}</Text>
                  <Text
                    style={[
                      styles.balanceVal,
                      {
                        color:
                          b.netSar > 0.01
                            ? PlatinumTheme.colors.emerald
                            : b.netSar < -0.01
                            ? '#FCA5A5'
                            : PlatinumTheme.colors.textSecondary,
                      },
                    ]}
                  >
                    {b.netSar > 0 ? `+${b.netSar.toFixed(2)} SAR` : `${b.netSar.toFixed(2)} SAR`}
                  </Text>
                </View>
              ))}

              <View style={styles.divider} />

              {settlements.length === 0 ? (
                <Text style={styles.settledTxt}>
                  {dict.moneyAllSettled ?? 'Everyone is settled up.'}
                </Text>
              ) : (
                settlements.map((s, idx) => (
                  <View key={`settle_${idx}`} style={styles.settleBox}>
                    <Text style={styles.settleTxt}>
                      {`${s.fromName} → ${s.toName}: ${s.amountSar.toFixed(2)} SAR`}
                    </Text>
                  </View>
                ))
              )}
            </View>

            {/* Expense History */}
            {expenses.length > 0 && (
              <View style={styles.card}>
                <View style={[styles.headerRow, rtl && styles.rowRtl]}>
                  <Text style={styles.sectionTitle}>
                    {`${dict.moneyHistoryTitle ?? 'Expenses'} (${expenses.length})`}
                  </Text>
                  <TouchableOpacity
                    style={styles.resetBtn}
                    onPress={clearExpenses}
                    accessibilityRole="button"
                  >
                    <Text style={styles.resetBtnTxt}>{dict.clear ?? 'Clear'}</Text>
                  </TouchableOpacity>
                </View>

                {expenses.map((e) => {
                  const payerName =
                    people.find((p) => p.id === e.paidById)?.name ?? e.paidById;
                  return (
                    <View key={e.id} style={[styles.expenseItem, rtl && styles.rowRtl]}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.expItemTitle}>{e.title}</Text>
                        <Text style={styles.expItemSub}>
                          {`${payerName} • ${e.amount.toFixed(2)} ${e.currency} (${e.amountInSar.toFixed(2)} SAR)`}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.delIconBtn}
                        onPress={() => removeExpense(e.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${e.title}`}
                      >
                        <Ionicons name="trash-outline" size={18} color={ld('#FCA5A5', '#800404')} />
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}

        {/* TAB 3: ATMS & EXCHANGE */}
        {activeTab === 'atms' && (
          <>
            <View style={styles.noticeBox}>
              <Ionicons name="location-outline" size={18} color={PlatinumTheme.colors.cyan} />
              <Text style={styles.noticeTxt}>
                {dict.atmDisclaimer ??
                  'Approximate locations of common Saudi bank branches and licensed exchange desks near Al-Haram and Masjid Nabawi. Live cash availability is not shown.'}
              </Text>
            </View>

            <View style={[styles.tabRow, rtl && styles.rowRtl]}>
              {(['all', 'makkah', 'madinah'] as const).map((city) => {
                const active = atmCity === city;
                const label =
                  city === 'all'
                    ? dict.lfFilterAll ?? 'All'
                    : city === 'makkah'
                    ? dict.makkah ?? 'Makkah'
                    : dict.madinah ?? 'Madinah';
                return (
                  <TouchableOpacity
                    key={`atm_city_${city}`}
                    style={[styles.tabBtn, active && styles.tabBtnActive]}
                    onPress={() => setAtmCity(city)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.tabTxt, active && styles.tabTxtActive]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {visibleAtms.map((point) => (
              <View key={point.id} style={styles.card}>
                <View style={[styles.headerRow, rtl && styles.rowRtl]}>
                  <Text style={[styles.sectionTitle, { flex: 1 }]}>{point.name}</Text>
                  <View style={styles.approxBadge}>
                    <Text style={styles.approxTxt}>{dict.lfApproxPin ?? 'Approx. pin'}</Text>
                  </View>
                </View>
                <Text style={styles.areaTxt}>{dict[point.areaKey] ?? ''}</Text>
                <Text style={styles.noticeTxt}>{dict[point.notesKey] ?? ''}</Text>
                <TouchableOpacity
                  style={styles.mapBtn}
                  onPress={() => void openAtmInMaps(point)}
                  accessibilityRole="button"
                >
                  <Ionicons name="navigate-outline" size={18} color={PlatinumTheme.colors.gold} />
                  <Text style={styles.mapBtnTxt}>
                    {dict.lfOpenMapBtn ?? 'Open direction in Maps'}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}
          </>
        )}
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 14, paddingBottom: 36 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowRtl: { flexDirection: 'row-reverse' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', flexShrink: 1 },
  closeBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  closeTxt: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700' },
  tabRow: { flexDirection: 'row', gap: 8 },
  tabBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  tabBtnActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  tabTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  tabTxtActive: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700' },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    padding: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  noticeTxt: { flex: 1, color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 15,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  sectionTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  label: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, fontWeight: '700' },
  amountInput: {
    minHeight: 54,
    backgroundColor: PlatinumTheme.colors.bg,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 22,
    fontWeight: '700',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  input: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.bg,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  inputRtl: { textAlign: 'right' },
  currencyScroll: { gap: 8, paddingVertical: 2 },
  currChip: {
    minWidth: 54,
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  currChipActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  currChipTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  currChipTxtActive: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700' },
  swapRow: { alignItems: 'center' },
  swapBtn: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swapBtnTxt: { color: PlatinumTheme.colors.gold, fontSize: 14, fontWeight: '700' },
  resultBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  resultSub: { color: PlatinumTheme.colors.textSecondary, fontSize: 14 },
  resultMain: { color: PlatinumTheme.colors.emerald, fontSize: 26, fontWeight: '700' },
  customActiveTag: { color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700' },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  smallGoldBtn: {
    minHeight: 48,
    minWidth: 68,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallGoldBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 14, fontWeight: '700' },
  resetBtn: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: ld('#3F1419', '#F6E4E6'),
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnTxt: { color: ld('#FCA5A5', '#800404'), fontSize: 13, fontWeight: '700' },
  peopleWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  personPill: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  personPillTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  personRemoveHit: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  modeBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeBtnActive: {
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderColor: PlatinumTheme.colors.gold,
  },
  modeBtnTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, fontWeight: '700' },
  modeBtnTxtActive: { color: PlatinumTheme.colors.gold, fontWeight: '700' },
  sharePersonName: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  primaryBtn: {
    minHeight: 50,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 15, fontWeight: '700' },
  balanceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  balanceName: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700' },
  balanceVal: { fontSize: 15, fontWeight: '700' },
  divider: { height: 1, backgroundColor: PlatinumTheme.colors.border, marginVertical: 4 },
  settledTxt: { color: PlatinumTheme.colors.emerald, fontSize: 14, fontWeight: '700' },
  settleBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  settleTxt: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700' },
  expenseItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.border,
  },
  expItemTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  expItemSub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12 },
  delIconBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  approxBadge: {
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  approxTxt: { color: PlatinumTheme.colors.cyan, fontSize: 11, fontWeight: '700' },
  areaTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700' },
  mapBtn: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mapBtnTxt: { color: PlatinumTheme.colors.gold, fontSize: 14, fontWeight: '700' },
});
