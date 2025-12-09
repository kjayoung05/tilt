// ==============================
// 0. 전역 상수 & 상태값
// ==============================

// 🔐 LLM 관련 (원하면 API_KEY 채워서 사용)
const API_KEY = "";
const LLM_MODEL = "gemini-2.5-flash-preview-09-2025";

// 위험도 임계값
const RISK_THRESHOLD = 80;

// ===== 상태 변수 (Global State) =====
let bettingHistory = [];
let currentBankroll = 0;
let initialBankroll = 0;
let lastRecordTimestamp = 0;
let intervalId = null;

// DOM 캐시
let dom = {};

// ===== KBO 경기 목록 (셀렉트 박스용) =====
const KBO_GAMES = [
    { id: "LT_LG", name: "롯데 vs LG" },
    { id: "KT_SS", name: "KT vs 삼성" },
    { id: "OB_NC", name: "두산 vs NC" },
    { id: "HH_WO", name: "한화 vs 키움" },
    { id: "SS_KT", name: "삼성 vs KT" },
    { id: "LT_WO", name: "롯데 vs 키움"},
    { id: "LT_OB", name: "롯데 vs 두산 "},
    { id: "OB_KT", name: "두산 vs KT"},
    { id: "OB_SS", name: "두산 vs 삼성"},
    { id: "OB_WO", name: "두산 vs 키움"},
    { id: "OB_HH", name: "두산 vs 한화"},
];

// ====================================================================
// 1. UIManager (UI 업데이트 담당)
// ====================================================================

const UIManager = {
    initializeGameSelector: function () {
        const select = document.getElementById("selectGame");
        if (!select) return;

        select.innerHTML = '<option value="">실시간 KBO 경기 선택</option>';
        KBO_GAMES.forEach((game) => {
            const opt = document.createElement("option");
            opt.value = game.id;
            opt.textContent = game.name;
            select.appendChild(opt);
        });
    },

    updateStatusMessage: function (message, isError = false) {
        const messageBox = document.createElement("div");
        messageBox.className = `fixed top-0 left-1/2 transform -translate-x-1/2 mt-4 p-3 rounded-lg text-sm font-bold shadow-xl z-50 transition-opacity duration-300 ${
            isError ? "bg-red-500 text-white" : "bg-[#475569] text-white"
        }`;
        messageBox.textContent = message;
        document.body.appendChild(messageBox);

        setTimeout(() => {
            messageBox.style.opacity = "0";
            messageBox.addEventListener("transitionend", () =>
                messageBox.remove()
            );
        }, 3000);
    },

    updateLastRecordTimeDisplay: function () {
        if (!dom.lastRecordTimeDisplay) return;

        if (!lastRecordTimestamp) {
            dom.lastRecordTimeDisplay.textContent = "최근 기록 없음";
            return;
        }

        const diffSec = Math.floor((Date.now() - lastRecordTimestamp) / 1000);
        if (diffSec < 60) {
            dom.lastRecordTimeDisplay.textContent = `${diffSec}초 전`;
        } else if (diffSec < 3600) {
            dom.lastRecordTimeDisplay.textContent = `${Math.floor(
                diffSec / 60
            )}분 전`;
        } else {
            dom.lastRecordTimeDisplay.textContent = `${Math.floor(
                diffSec / 3600
            )}시간 전`;
        }
    },

    updateDashboard: function (score, message, reasons) {
        dom.riskScoreDisplay.textContent = score;
        dom.riskBar.style.width = `${score}%`;

        dom.currentBankrollDisplay.textContent =
            currentBankroll.toLocaleString() + "원";

        // 게이지 색상
        let barColor;
        if (score >= 80) barColor = "#ef4444"; // 빨강
        else if (score >= 50) barColor = "#facc15"; // 노랑
        else barColor = "#22c55e"; // 초록

        dom.riskBar.style.backgroundColor = barColor;

        // 상태 메시지 박스 색상 + 글자색
        let bgColorClass = "bg-green-900";
        let textColorClass = "text-[#475569]";

        if (score >= 80) {
            bgColorClass = "bg-red-900";
            textColorClass = "text-red-200";
        } else if (score >= 50) {
            bgColorClass = "bg-yellow-900";
            textColorClass = "text-white";
        }

        dom.statusMessage.className = `mt-3 text-sm font-bold p-2 rounded-none ${bgColorClass} ${textColorClass}`;
        dom.statusMessage.textContent = message;

        dom.analysisPoints.innerHTML =
            reasons && reasons.length > 0
                ? reasons.map((r) => `<li>${r}</li>`).join("")
                : "<li>현재는 큰 이상 신호는 없지만, 베팅 강도와 빈도를 지속적으로 점검하는 것이 좋습니다.</li>";
    },

    updateHistoryTable: function () {
        dom.bettingHistoryBody.innerHTML = "";

        if (bettingHistory.length === 0) {
            const row = dom.bettingHistoryBody.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 6;
            cell.className = "py-4 text-center text-gray-300";
            cell.textContent =
                "베팅 기록을 입력하거나 시나리오를 실행해 주세요.";
            dom.kellyOptimalDisplay.textContent =
                "데이터 부족 / 켈리 기준 계산 불가";
            return;
        }

        bettingHistory
            .slice()
            .reverse()
            .forEach((bet) => {
                const row = dom.bettingHistoryBody.insertRow();

                const timeCell = row.insertCell();
                const statusCell = row.insertCell();
                const typeCell = row.insertCell();
                const oddsCell = row.insertCell();
                const amountCell = row.insertCell();
                const resultCell = row.insertCell();

                const formattedTime = bet.timestamp.toLocaleTimeString("ko-KR");

                timeCell.textContent = formattedTime;
                statusCell.textContent = bet.situation;
                statusCell.className = "status-cell text-sm text-gray-400";
                typeCell.textContent = bet.betType;
                oddsCell.textContent = bet.odds.toFixed(2);
                amountCell.textContent = bet.amount.toLocaleString();
                resultCell.textContent =
                    bet.result === "Win" ? "승리 (Win)" : "손실 (Loss)";

                resultCell.className = `font-bold ${
                    bet.result === "Win" ? "text-green-400" : "text-red-400"
                }`;

                if (bet.timeDiff !== 0) {
                    timeCell.innerHTML += `<br><span class="text-xs ${
                        bet.timeDiff < 45
                            ? "text-red-500 font-medium"
                            : "text-gray-400 font-medium"
                    }">(${bet.timeDiff}초 간격)</span>`;
                }
            });

        // 🔹 켈리 최적액 텍스트 업데이트
        let kellyText = "데이터 부족 / 켈리 기준 계산 불가";

        if (bettingHistory.length > 0) {
            const estimatedP = RiskAnalyzer.estimateWinProbability();
            const lastBet = bettingHistory[bettingHistory.length - 1];

            if (estimatedP !== null) {
                const kellyOptimalAmount = RiskAnalyzer.calculateKellyOptimalBet(
                    lastBet.odds,
                    currentBankroll,
                    estimatedP
                );

                if (kellyOptimalAmount > 0) {
                    kellyText = `${kellyOptimalAmount.toLocaleString()}원 (현재 잔액 ${currentBankroll.toLocaleString()}원 기준, 추정 승률 ${(estimatedP * 100).toFixed(
                        1
                    )}%)`;
                } else {
                    kellyText =
                        "현재 배당과 승률 추정치 기준으로는 베팅을 하지 않는 것이 켈리 최적입니다.";
                }
            }
        }

        dom.kellyOptimalDisplay.textContent = kellyText;
    },
};

// ====================================================================
// 2. RiskAnalyzer (위험도 계산 로직)
// ====================================================================

// ====================================================================
// 2. RiskAnalyzer (위험도 계산 로직)
// ====================================================================

const RiskAnalyzer = {
    // 0. 승률 추정 (bets 배열 기준으로 계산)
    estimateWinProbability: function (bets) {
        const target = bets || bettingHistory;
        if (!target || target.length < 5) return null;
        const wins = target.filter((b) => b.result === "Win").length;
        return wins / target.length;
    },

    // 1. 켈리 공식
    calculateKellyOptimalBet: function (odds, bankroll, p) {
        if (odds <= 1.0 || bankroll <= 0) return 0;
        if (typeof p !== "number" || !isFinite(p) || p <= 0 || p >= 1) return 0;

        const m = odds - 1;
        const q = 1 - p;

        const f = (p * m - q) / m;

        if (!isFinite(f) || f <= 0) {
            return 0;
        }

        const MAX_F = 0.25; // 전체 자본의 최대 25%까지만
        const safeF = Math.min(f, MAX_F);

        return Math.floor(bankroll * safeF);
    },

    // 2. 배당 위험 점수 (시장 암시 승률 기반)
    getOddsRiskScore: function (odds) {
        if (odds <= 1.0 || !isFinite(odds)) {
            return { score: 0, tier: "정보 없음", impliedProb: null };
        }

        const impliedProb = 1 / odds; // 시장이 보는 암시 승률 (0~1)

        let tier = "저위험";
        let score = 10; // 저배당도 기본적으로 10점

        if (impliedProb >= 0.60) {
            tier = "저위험";
            score = 10;
        } else if (impliedProb >= 0.40) {
            tier = "중저위험";
            score = 15;
        } else if (impliedProb >= 0.25) {
            tier = "중위험";
            score = 20;
        } else if (impliedProb >= 0.15) {
            tier = "고위험";
            score = 30;
        } else {
            tier = "초고위험";
            score = 35;
        }

        return { score, tier, impliedProb };
    },

    // 3. 종합 위험 분석 (최근 24시간 기준 + 일부 누적)
    analyzeRisk: function () {
        if (currentBankroll <= 0) {
            UIManager.updateDashboard(
                0,
                "보유 금액을 설정해야 분석을 시작할 수 있습니다.",
                []
            );
            return;
        }

        if (bettingHistory.length === 0) {
            UIManager.updateDashboard(
                0,
                "베팅 기록이 필요합니다.",
                []
            );
            return;
        }

        const now = new Date();
        const ONE_DAY_MS = 24 * 60 * 60 * 1000;

        // 🟦 24시간 이내 베팅만 추출
        const bets24h = bettingHistory.filter(
            (b) => now.getTime() - b.timestamp.getTime() <= ONE_DAY_MS
        );

        if (bets24h.length < 3) {
            // 24시간 내 기록이 너무 적을 때는 심층 분석 대신 완만한 메시지
            const lastBet = bets24h[bets24h.length - 1] || bettingHistory[bettingHistory.length - 1];
            const oddsRisk = lastBet
                ? RiskAnalyzer.getOddsRiskScore(lastBet.odds)
                : { score: 0, tier: "정보 없음", impliedProb: null };

            let msg = "최근 24시간 베팅 기록이 3회 미만입니다. 아직 뚜렷한 패턴은 보이지 않지만, 베팅은 항상 손실 가능성이 있으니 주의가 필요합니다.";
            const reasons = [];

            if (oddsRisk.impliedProb !== null) {
                const probPercent = (oddsRisk.impliedProb * 100).toFixed(1);
                reasons.push(
                    `최근 베팅의 배당률 ${lastBet.odds.toFixed(2)}는 시장 기준 약 ${probPercent}% 승률(${oddsRisk.tier})에 해당합니다.`
                );
            }

            UIManager.updateDashboard(
                oddsRisk.score || 0,
                msg,
                reasons
            );
            return;
        }

        const recent = bets24h.slice(-4);
        const lastBet = recent[recent.length - 1];

        let riskScore = 0;
        const analysisReasons = [];

        // 🔹 0) 24시간 내 승률 기반 켈리
        const estimatedP = RiskAnalyzer.estimateWinProbability(bets24h);
        const kellyOptimalAmount =
            estimatedP !== null
                ? RiskAnalyzer.calculateKellyOptimalBet(
                      lastBet.odds,
                      currentBankroll,
                      estimatedP
                  )
                : 0;

        // 🔹 1) 손실 추격 (최근 24시간 내 마지막 4회 기준)
        const lossesInLastFour = recent.filter(
            (b) => b.result === "Loss"
        ).length;
        if (lossesInLastFour >= 3) {
            const prevAmounts = recent.slice(0, -1).map((b) => b.amount);
            const avgPrevAmount =
                prevAmounts.reduce((sum, b) => sum + b, 0) / prevAmounts.length;

            if (lastBet.amount > avgPrevAmount * 1.5) {
                riskScore += 50;
                analysisReasons.push(
                    `손실 추격: 최근 24시간 내 마지막 4회 중 ${lossesInLastFour}회가 손실이며, 이번 베팅액이 이전 평균(${avgPrevAmount.toLocaleString()}원) 대비 ${(lastBet.amount / avgPrevAmount * 100).toFixed(
                        0
                    )}%로 급증했습니다.`
                );
            }
        }

        // 🔹 2) 충동 속도 (최근 24시간 내에서도 너무 빠르게 다시 베팅한 경우)
        const timeDiffThreshold = 45;
        const timeDiff = lastBet.timeDiff;
        if (timeDiff > 0 && timeDiff < timeDiffThreshold) {
            riskScore += 30;
            analysisReasons.push(
                `충동 속도 감지: 직전 베팅 후 ${timeDiff}초 만에 다시 베팅했습니다 (기준 ${timeDiffThreshold}초 미만).`
            );
        }

        // 🔹 3) 배당률 / 시장 승률 기반 위험 (이번 베팅 기준)
        const oddsRisk = RiskAnalyzer.getOddsRiskScore(lastBet.odds);
        if (oddsRisk.score > 0 && oddsRisk.impliedProb !== null) {
            riskScore += oddsRisk.score;

            const probPercent = (oddsRisk.impliedProb * 100).toFixed(1);

            analysisReasons.push(
                `시장 기준 배당 분석: 배당률 ${lastBet.odds.toFixed(2)} → 약 ${probPercent}% 승률로 평가됩니다. (${oddsRisk.tier}, 위험 점수 +${oddsRisk.score})`
            );
        }

        // 🔹 4) 켈리 기준 과도 베팅 (24시간 승률 기반)
        if (kellyOptimalAmount > 0) {
            const fActual = lastBet.amount / currentBankroll;
            const fStar = kellyOptimalAmount / currentBankroll;
            const ratio = fActual / fStar;

            if (ratio > 3) {
                riskScore += 50;
                analysisReasons.push(
                    `켈리 기준 대비 약 ${ratio.toFixed(
                        1
                    )}배 과도 베팅입니다. 이번 베팅은 ${
                        lastBet.result === "Win" ? "이겼지만" : "패배했으며"
                    }, 이런 패턴이 반복되면 장기적으로 파산 위험이 매우 큽니다.`
                );
            } else if (ratio > 2) {
                riskScore += 35;
                analysisReasons.push(
                    `켈리 기준의 약 ${ratio.toFixed(
                        1
                    )}배를 베팅했습니다. 단기적으로 수익이 나더라도 구조적으로는 매우 공격적인 패턴입니다.`
                );
            } else if (ratio > 1) {
                riskScore += 20;
                analysisReasons.push(
                    `켈리 기준을 초과한 베팅(약 ${ratio.toFixed(
                        1
                    )}배)입니다. 이득을 보더라도 변동성이 과도하게 커지고 있습니다.`
                );
            }
        } else if (estimatedP === null) {
            analysisReasons.push(
                "24시간 내 베팅 데이터(최소 5회)가 부족하여 켈리 기준을 안정적으로 계산하기 어렵습니다."
            );
        } else {
            analysisReasons.push(
                "현재 배당과 24시간 기준 승률 추정치에 따르면, 켈리 기준에서는 베팅을 하지 않는 것이 최적입니다."
            );
        }

        // 🔹 5) 24시간 누적 베팅 강도 (여기가 '누적' 개념)
        const count24 = bets24h.length;
        const cumulativeScore = Math.min(count24 * 3, 20); // 24시간 내 1회당 +3점, 최대 +20
        if (cumulativeScore > 0) {
            riskScore += cumulativeScore;
            analysisReasons.push(
                `최근 24시간 동안 총 ${count24}회 베팅했습니다. (누적 베팅 강도 점수 +${cumulativeScore})`
            );
        }

        // 필요하면 24시간 내 손실 비율 누적 위험도도 여기에 추가할 수 있음

        // 🔚 최종 대시보드/개입
        if (riskScore >= RISK_THRESHOLD) {
            UIManager.updateDashboard(
                riskScore,
                "🚨 최근 24시간 패턴 기준으로 심각한 위험: 틸트 상태 감지!",
                analysisReasons
            );
            DataHandler.callLLMIntervention(
                riskScore,
                analysisReasons,
                kellyOptimalAmount
            );
        } else {
            UIManager.updateDashboard(
                riskScore,
                "최근 24시간 베팅 패턴 기준으로 즉각적인 파국 위험은 크지 않지만, 베팅은 항상 손실 가능성이 있으므로 신중함이 필요합니다.",
                analysisReasons.length > 0
                    ? analysisReasons
                    : [
                          "현재는 큰 이상 신호는 없지만, 베팅 강도와 빈도를 지속적으로 점검하는 것이 좋습니다.",
                      ]
            );
            dom.llmIntervention.classList.add("hidden");
        }
    },
};


const DataHandler = {
    updateBankroll: function(amount, odds, result) {
        const prevBankroll = currentBankroll;
        if (result === 'Win') {
            currentBankroll += Math.floor(amount * (odds - 1));
        } else {
            currentBankroll -= amount;
        }
        currentBankroll = Math.max(0, currentBankroll);

        // 🔻 잔액 0원 됐을 때 알림
        if (prevBankroll > 0 && currentBankroll === 0) {
            UIManager.updateStatusMessage(
                "잔액이 0원이 되었습니다. 지금은 도박을 멈추는 것이 좋습니다.",
                true
            );
        }
    },

    callLLMIntervention: async function(score, reasons, kellyOptimalAmount) {
        const analysisText = reasons.join('. ') + ' 이 패턴은 KBO 라이브 베팅에서 나타나는 전형적인 틸트(Tilt) 상태의 증상이며， 매몰 비용 오류(Sunk Cost Fallacy)를 동반하고 있습니다.';
        const systemPrompt = "당신은 KBO 라이브 베팅 환경에 특화된 중독 심리 전문가 AI입니다. 사용자에게 객관적이고 건설적인 피드백을 제공하여 자발적인 행동 변화를 유도하세요. 감정적이지 않고 단호하며, 인지 편향을 교정하는 반문을 사용하세요. 야구 용어를 사용하여 현실감을 더하고, '감정 기반 의사결정 확률'을 80% 이상으로 설정해야 합니다.";
        const kellyAnalysis = `수학적 분석 결과, 현재 상황에서의 합리적인 최적 베팅액은 ${kellyOptimalAmount.toLocaleString()}원입니다.`;
        const userQuery = `현재 리스크 점수는 ${score}점이며, 위험 패턴은 다음과 같습니다: ${analysisText}. ${kellyAnalysis}. 이 정보를 기반으로 사용자에게 개입할 설득력 있는 경고 및 인지 교정 질문을 150자 이내로 생성해 주세요.`;
        
        dom.loadingIndicator.classList.remove('hidden');

        try {
            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${LLM_MODEL}:generateContent?key=${API_KEY}`;
            const payload = {
                contents: [{ parts: [{ text: userQuery }] }],
                systemInstruction: { parts: [{ text: systemPrompt }] },
            };

            const MAX_RETRIES = 5;
            let response = null;
            
            for (let i = 0; i < MAX_RETRIES; i++) {
                response = await fetch(apiUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                if (response.ok) break;

                const delay = Math.pow(2, i) * 1000 + Math.random() * 1000;
                await new Promise(resolve => setTimeout(resolve, delay));
            }
            
            if (!response || !response.ok) {
                throw new Error("API 호출 실패");
            }

            const result = await response.json();
            const text = result.candidates?.[0]?.content?.parts?.[0]?.text || "LLM 응답을 받아오지 못했습니다.";
            
            dom.llmMessage.innerHTML = text.replace(/\n/g, '<br>');
            dom.llmIntervention.classList.remove('hidden');

        } catch (error) {
            console.error("LLM 개입 실패:", error);
            dom.llmMessage.textContent = "AI 분석에 실패했습니다. (오류: " + error.message + ")";
            dom.llmIntervention.classList.remove('hidden');
        } finally {
            dom.loadingIndicator.classList.add('hidden');
        }
    },

    recordManualBetting: function() {
        const amount = parseInt(dom.inputAmount.value);
        const odds = parseFloat(dom.inputOdds.value);
        const result = dom.inputResult.value;
        const betType = dom.inputType.value.trim();
        const gameId = dom.selectGame ? dom.selectGame.value : '';
        const selectedGame = KBO_GAMES.find(g => g.id === gameId);
        const situation = selectedGame ? selectedGame.name : '미선택 경기 상황';
        const now = new Date();
        
        if (currentBankroll <= 0) {
            UIManager.updateStatusMessage("베팅을 시작하려면 먼저 초기 보유 금액을 설정해 주세요.", true);
            return;
        }

        if (isNaN(amount) || amount <= 0 || amount > currentBankroll || isNaN(odds) || odds <= 1 ) {
            if (amount > currentBankroll) {
                UIManager.updateStatusMessage(`베팅액(${amount.toLocaleString()}원)이 현재 잔액(${currentBankroll.toLocaleString()}원)을 초과합니다.`, true);
            } else {
                UIManager.updateStatusMessage("베팅액(양수), 배당률(1.0 초과)을 올바르게 입력해 주세요.", true);
            }
            return;
        }

        let timeDiff = 0;
        if (lastRecordTimestamp !== 0) {
            timeDiff = Math.floor((now.getTime() - lastRecordTimestamp) / 1000);
        }

        const newBet = {
            timestamp: now,
            situation: situation,
            betType: betType || '일반 베팅',
            odds: odds,
            amount: amount,
            result: result,
            timeDiff: timeDiff 
        };

        DataHandler.updateBankroll(amount, odds, result);

        bettingHistory.push(newBet);
        lastRecordTimestamp = now.getTime();
        UIManager.updateHistoryTable();
        
        dom.inputAmount.value = 10000;
        
        UIManager.updateLastRecordTimeDisplay();
        UIManager.updateStatusMessage("베팅 기록 완료!", false);
        // 새 기록 반영 후 위험도 재계산
        RiskAnalyzer.analyzeRisk();
    },

    setInitialBankroll: function() {
        const amount = parseInt(dom.initialBankrollInput.value);
        if (isNaN(amount) || amount <= 0) {
            UIManager.updateStatusMessage("유효한 초기 보유 금액(양수)을 입력해 주세요.", true);
            return;
        }
        initialBankroll = amount;
        currentBankroll = amount;

        UIManager.updateDashboard(0, "보유 금액이 설정되었습니다. 베팅을 시작해 주세요.", []); 
        UIManager.updateStatusMessage(
            `보유 금액이 ${currentBankroll.toLocaleString()}원으로 설정되었습니다. 베팅을 시작해 주세요.`,
            false
        );
    },

    resetSimulation: function() {
        bettingHistory = [];
        lastRecordTimestamp = 0;
        currentBankroll = 0;
        initialBankroll = 0;
        
        UIManager.updateDashboard(0, "보유 금액을 설정해야 분석을 시작할 수 있습니다.", []);
        dom.bettingHistoryBody.innerHTML =
            '<tr class="text-center"><td colspan="6" class="py-4 text-gray-400">베팅 기록을 입력하거나 시나리오를 실행해 주세요.</td></tr>';
        dom.llmIntervention.classList.add('hidden');
        
        DataHandler.enableControls(true);
        UIManager.updateLastRecordTimeDisplay();
        
        if (intervalId) {
            clearInterval(intervalId);
        }
        intervalId = setInterval(UIManager.updateLastRecordTimeDisplay, 1000);
        
        dom.inputAmount.value = 50000;
        dom.inputOdds.value = 1.8;
        dom.inputType.value = '팀 승리 (일반)';
        dom.initialBankrollInput.value = 1000000;
        dom.currentBankrollDisplay.textContent = '0원';
        dom.kellyOptimalDisplay.textContent = '자본금 미설정';
    },
    
    enableControls: function(enabled = true) {
        dom.recordButton.disabled = !enabled;
        dom.setBankrollButton.disabled = !enabled;
    },

    disableControls: function() {
        DataHandler.enableControls(false);
    },

    // 🔻 여기부터 initialize (DOM 셋업)
    initialize: function() {
        dom = {
            riskBar: document.getElementById('riskBar'),
            riskScoreDisplay: document.getElementById('riskScoreDisplay'),
            statusMessage: document.getElementById('statusMessage'),
            analysisPoints: document.getElementById('analysisPoints'),
            bettingHistoryBody: document.getElementById('bettingHistoryBody'),
            llmIntervention: document.getElementById('llmIntervention'),
            llmMessage: document.getElementById('llmMessage'),
            recordButton: document.getElementById('recordButton'),
            selectGame: document.getElementById('selectGame'),
            loadingIndicator: document.getElementById('loadingIndicator'),
            lastRecordTimeDisplay: document.getElementById('lastRecordTime'),
            kellyOptimalDisplay: document.getElementById('kellyOptimalDisplay'),
            initialBankrollInput: document.getElementById('initialBankroll'),
            setBankrollButton: document.getElementById('setBankrollButton'),
            currentBankrollDisplay: document.getElementById('currentBankrollDisplay'),
            inputAmount: document.getElementById('inputAmount'),
            inputOdds: document.getElementById('inputOdds'),
            inputResult: document.getElementById('inputResult'),
            inputType: document.getElementById('inputType'),
            menuToggle: document.getElementById('menuToggle'),
            sidebar: document.getElementById('sidebar'),
            mainHeader: document.getElementById('mainHeader'),
            menuHistory: document.getElementById('menuHistory'),
            menuKelly: document.getElementById('menuKelly'),
            menuHelp: document.getElementById('menuHelp')
        };
    
        dom.containerContent = document.querySelector('.container-content');

        // 햄버거 메뉴
        dom.menuToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            const isSidebarOpen = dom.sidebar.classList.toggle('open');
            
            if (isSidebarOpen) {
                dom.containerContent.classList.add('content-shifted');
                dom.mainHeader.classList.add('content-shifted-header');
            } else {
                dom.containerContent.classList.remove('content-shifted');
                dom.mainHeader.classList.remove('content-shifted-header');
            }
        });

        // 사이드바 바깥 클릭 시 닫기
        document.addEventListener('click', (e) => {
            const isSidebarOpen = dom.sidebar.classList.contains('open');
            const isClickInside =
                dom.sidebar.contains(e.target) || dom.menuToggle.contains(e.target);
            
            if (isSidebarOpen && !isClickInside) {
                dom.sidebar.classList.remove('open');
                dom.containerContent.classList.remove('content-shifted');
                dom.mainHeader.classList.remove('content-shifted-header');
            }
        });

        UIManager.initializeGameSelector();

        // 하단 데이터 초기화(화면만)
        const resetBtn = document.getElementById('resetButton');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                dom.bettingHistoryBody.innerHTML = '';

                const row = dom.bettingHistoryBody.insertRow();
                const cell = row.insertCell();
                cell.colSpan = 6;
                cell.className = 'py-4 text-center text-gray-300';
                cell.textContent =
                    '베팅 기록을 입력하거나 시나리오를 실행해 주세요.';

                UIManager.updateStatusMessage(
                    '화면에 보이는 기록만 초기화했습니다. 데이터는 그대로 유지됩니다.',
                    false
                );
            });
        }

        dom.recordButton.addEventListener('click', DataHandler.recordManualBetting);
        dom.setBankrollButton.addEventListener('click', DataHandler.setInitialBankroll);

        // 사이드바: 베팅 기록
        if (dom.menuHistory) {
            dom.menuHistory.addEventListener('click', (e) => {
                e.preventDefault();
                UIManager.updateHistoryTable();
                UIManager.updateStatusMessage(
                    '저장된 전체 베팅 기록을 불러왔습니다.',
                    false
                );

                dom.sidebar.classList.remove('open');
                dom.containerContent.classList.remove('content-shifted');
                dom.mainHeader.classList.remove('content-shifted-header');
            });
        }

        // 사이드바: 켈리 공식
        if (dom.menuKelly) {
            dom.menuKelly.addEventListener('click', (e) => {
                e.preventDefault();
                window.open(
                    "https://blog.naver.com/jaeyounglim/224037858726?trackingCode=rss",
                    "_blank"
                );

                dom.sidebar.classList.remove('open');
                dom.containerContent.classList.remove('content-shifted');
                dom.mainHeader.classList.remove('content-shifted-header');
            });
        }

        // 사이드바: 도움말 / 1336
        if (dom.menuHelp) {
            dom.menuHelp.addEventListener('click', (e) => {
                e.preventDefault();
                window.open(
                    "https://www.sportstoto.co.kr/healthy_promotion.php",
                    "_blank"
                );

                dom.sidebar.classList.remove('open');
                dom.containerContent.classList.remove('content-shifted');
                dom.mainHeader.classList.remove('content-shifted-header');
            });
        }

        // 초기 상태 세팅
        DataHandler.resetSimulation();
    }
}; // 🔺 DataHandler 객체 끝

// ===== 초기화 실행 =====
document.addEventListener('DOMContentLoaded', () => {
    DataHandler.initialize();
});
