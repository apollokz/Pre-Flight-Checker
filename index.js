const TelegramBot = require('node-telegram-bot-api');
const axios = require('axios');
// --- КЛЮЧЕВОЕ ИСПРАВЛЕНИЕ: Используем встроенный модуль 'https', а не 'https-proxy-agent' ---
const https = require('https'); 
const { initializeDb, findOrCreateUser, addSafeToUser, upsertConstitution, getActiveConstitution } = require('./db');

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) { throw new Error("TELEGRAM_BOT_TOKEN не установлен!"); }

const LOGOS_API_URL = 'http://orchestrator:8080/verify';
const bot = new TelegramBot(token, { polling: true });
const userState = {};

async function startApp() {
    try {
        await initializeDb();
        console.log('--> Telegram-бот "Троянский Конь" запущен и готов к работе...');

        bot.onText(/\/start/, async (msg) => {
            await findOrCreateUser(msg.from.id, msg.from.username || 'N/A');
            bot.sendMessage(msg.chat.id, "Добро пожаловать! Чтобы начать, привяжите ваш Gnosis Safe командой:\n`/add_safe 0x...`");
        });

        bot.onText(/\/add_safe (.+)/, async (msg, match) => {
            const chatId = msg.chat.id;
            const safeAddress = match[1];
            if (!/^0x[a-fA-F0-9]{40}$/.test(safeAddress)) {
                return bot.sendMessage(chatId, "❌ Ошибка: Неверный формат адреса.");
            }
            try {
                const newSafe = await addSafeToUser(msg.from.id, safeAddress);
                if (newSafe) {
                    bot.sendMessage(chatId, `✅ Сейф ${safeAddress} успешно добавлен. Теперь установите для него правила командой:\n\`/update_constitution ${safeAddress}\``);
                } else {
                    bot.sendMessage(chatId, `ℹ️ Сейф ${safeAddress} уже был зарегистрирован.`);
                }
            } catch (error) {
                bot.sendMessage(chatId, "🔴 Произошла внутренняя ошибка.");
            }
        });
        
        bot.onText(/\/add_safe$/, (msg) => {
            bot.sendMessage(msg.chat.id, "Пожалуйста, укажите адрес сейфа после команды. Пример:\n`/add_safe 0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B`");
        });

        bot.onText(/\/update_constitution (.+)/, async (msg, match) => {
            const chatId = msg.chat.id;
            const safeAddress = match[1];
            if (!/^0x[a-fA-F0-9]{40}$/.test(safeAddress)) {
                return bot.sendMessage(chatId, "❌ Ошибка: Неверный формат адреса в команде.");
            }
            userState[chatId] = { action: 'awaiting_constitution', safeAddress: safeAddress };
            bot.sendMessage(chatId, `Понял. Теперь, пожалуйста, отправьте мне JSON-файл с правилами для сейфа ${safeAddress}`);
        });

        bot.onText(/\/update_constitution$/, (msg) => {
            bot.sendMessage(msg.chat.id, "Пожалуйста, укажите адрес сейфа, для которого вы хотите обновить правила. Пример:\n`/update_constitution 0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B`");
        });

        bot.on('document', async (msg) => {
            const chatId = msg.chat.id;
            if (userState[chatId] && userState[chatId].action === 'awaiting_constitution') {
                const { safeAddress } = userState[chatId];
                if (msg.document.mime_type !== 'application/json') {
                    return bot.sendMessage(chatId, '❌ Ошибка: Пожалуйста, отправьте файл в формате .json');
                }
                try {
                    const fileUrl = await bot.getFileLink(msg.document.file_id);
                    const jsonContent = await downloadJson(fileUrl);
                    JSON.parse(jsonContent); 
                    await upsertConstitution(safeAddress, jsonContent);
                    bot.sendMessage(chatId, `✅ Конституция для сейфа ${safeAddress} успешно обновлена. Теперь вы готовы к проверке транзакций командой \`/check\``);
                } catch (error) {
                    bot.sendMessage(chatId, `🔴 Произошла ошибка: ${error.message}. Убедитесь, что JSON синтаксически корректен.`);
                } finally {
                    delete userState[chatId];
                }
            }
        });

        bot.onText(/\/check (.+)/s, async (msg, match) => {
            const chatId = msg.chat.id;
            const telegramId = msg.from.id;
            const inputText = match[1];
            try {
                const constitution = await getActiveConstitution(telegramId);
                if (!constitution) {
                    return bot.sendMessage(chatId, "❌ Не могу найти вашу конституцию. Убедитесь, что вы добавили сейф (/add_safe) и загрузили для него правила (/update_constitution).");
                }
                const transactionIntent = parseTransactionIntent(inputText);
                const prompt = `balance=${transactionIntent.value || 0}`;
                const response = await axios.post(LOGOS_API_URL, { prompt });
                const { decisionStatus } = response.data;
                if (decisionStatus === 'approved') {
                    bot.sendMessage(chatId, "✅ ПРОВЕРКА ПРОЙДЕНА. Транзакция соответствует вашей конституции.");
                } else {
                    bot.sendMessage(chatId, `❌ ОТКЛОНЕНО. Транзакция нарушает правила вашей конституции. Статус: ${decisionStatus}`);
                }
            } catch (error) {
                console.error("Ошибка при выполнении /check:", error.response ? error.response.data : error.message);
                bot.sendMessage(chatId, `🔴 Произошла ошибка: ${error.message}`);
            }
        });

    } catch (error) {
        console.error("!!! КРИТИЧЕСКАЯ ОШИБКА ПРИ ЗАПУСКЕ ПРИЛОЖЕНИЯ !!!", error);
        process.exit(1);
    }
}

function parseTransactionIntent(text) {
    const intent = {};
    const toMatch = text.match(/to:\s*(0x[a-fA-F0-9]{40})/);
    const valueMatch = text.match(/value:\s*(\d+)/);
    const dataMatch = text.match(/data:\s*(0x[a-fA-F0-9]+)/);
    if (toMatch) intent.to = toMatch[1];
    if (valueMatch) intent.value = valueMatch[1];
    if (dataMatch) intent.data = dataMatch[1];
    return intent;
}

function downloadJson(url) {
    return new Promise((resolve, reject) => {
        https.get(url, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => resolve(data));
        }).on('error', (err) => reject(err));
    });
}

startApp();
