import React, { useEffect, useState } from 'react';
import {
View,
Text,
TextInput,
TouchableOpacity,
StyleSheet,
Alert,
ActivityIndicator,
ScrollView,
KeyboardAvoidingView,
Platform,
StatusBar,
Modal,
RefreshControl,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const firebaseConfig = {
  apiKey: "AIzaSyDIkYn2EbDhqOHAoaQoKGWE6cWcyS0KEZI",
  authDomain: "project-8578256924760351973.firebaseapp.com",
  projectId: "project-8578256924760351973",
  storageBucket: "project-8578256924760351973.firebasestorage.app",
  messagingSenderId: "608760830162",
  appId: "1:608760830162:web:1fc266d7f5b9f8c711f50b",
  measurementId: "G-569QTTTEMJ"
};

const API_KEY = firebaseConfig.apiKey;
const PROJECT_ID = firebaseConfig.projectId;
const AUTH_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:';
const TOKEN_URL = 'https://securetoken.googleapis.com/v1/token?key=' + API_KEY;
const DB_PATH = `projects/${PROJECT_ID}/databases/(default)/documents`;
const FS_URL = `https://firestore.googleapis.com/v1/${DB_PATH}`;
const CHAVE_SESSAO = 'gamezone_sessao';

let sessao = null; // { uid, email, nome, idToken, refreshToken, expiraEm }
const ouvintes = new Set();

function notificar() {
ouvintes.forEach((cb) => cb(sessao));
}

function ouvirSessao(cb) {
ouvintes.add(cb);
return () => ouvintes.delete(cb);
}

async function persistirSessao() {
try {
if (sessao) await AsyncStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
else await AsyncStorage.removeItem(CHAVE_SESSAO);
} catch (e) {
console.log('Falha ao salvar sessão:', e);
}
}

async function chamarAuth(endpoint, corpo) {
const r = await fetch(`${AUTH_URL}${endpoint}?key=${API_KEY}`, {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(corpo),
});
const dados = await r.json();
if (!r.ok) {
const msg = dados?.error?.message || 'ERRO';
const erro = new Error(msg);
erro.code = msg.split(' ')[0].split(':')[0].trim();
throw erro;
}
return dados;
}

function montarSessao(d, nome) {
return {
uid: d.localId,
email: d.email,
nome: nome || d.displayName || d.email.split('@')[0],
idToken: d.idToken,
refreshToken: d.refreshToken,
expiraEm: Date.now() + (Number(d.expiresIn || 3600) - 60) * 1000,
};
}

async function tokenValido() {
if (!sessao) throw new Error('Usuário não autenticado.');
if (Date.now() < sessao.expiraEm) return sessao.idToken;

const r = await fetch(TOKEN_URL, {
method: 'POST',
headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(sessao.refreshToken),
});
const d = await r.json();
if (!r.ok) throw new Error(d?.error?.message || 'TOKEN_EXPIRED');

sessao = {
...sessao,
idToken: d.id_token,
refreshToken: d.refresh_token,
expiraEm: Date.now() + (Number(d.expires_in) - 60) * 1000,
};
await persistirSessao();
return sessao.idToken;
}

async function restaurarSessao() {
try {
const salvo = await AsyncStorage.getItem(CHAVE_SESSAO);
if (salvo) {
sessao = JSON.parse(salvo);
await tokenValido();
}
} catch (e) {
sessao = null;
await persistirSessao();
}
notificar();
}

async function entrarComEmail(email, senha) {
const d = await chamarAuth('signInWithPassword', { email, password: senha, returnSecureToken: true });
sessao = montarSessao(d);
await persistirSessao();
notificar();
}

async function cadastrarUsuario(nome, email, senha) {
const d = await chamarAuth('signUp', { email, password: senha, returnSecureToken: true });
try {
await chamarAuth('update', { idToken: d.idToken, displayName: nome, returnSecureToken: false });
} catch (e) {
console.log('Falha ao salvar nome no Auth:', e);
}
sessao = montarSessao(d, nome);
try {
await criarPerfil();
} catch (e) {
avisar('Aviso', 'Conta criada, mas o perfil não foi salvo no Firestore: ' + e.message);
}
await persistirSessao();
notificar();
}

async function recuperarSenhaEmail(email) {
await chamarAuth('sendOobCode', { requestType: 'PASSWORD_RESET', email });
}

async function sairDaConta() {
sessao = null;
await persistirSessao();
notificar();
}

// ---------- Firestore ----------
async function chamarFirestore(url, opcoes = {}) {
const token = await tokenValido();
const r = await fetch(url, {
...opcoes,
headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
});
if (r.status === 404) return null;
const d = await r.json();
if (!r.ok) {
const msg = d?.error?.message || (Array.isArray(d) && d[0]?.error?.message) || 'Erro no Firestore';
throw new Error(msg);
}
return d;
}

function lerCampos(fields = {}) {
const obj = {};
for (const [k, v] of Object.entries(fields)) {
if ('integerValue' in v) obj[k] = Number(v.integerValue);
else if ('doubleValue' in v) obj[k] = Number(v.doubleValue);
else if ('stringValue' in v) obj[k] = v.stringValue;
else if ('booleanValue' in v) obj[k] = v.booleanValue;
else if ('timestampValue' in v) obj[k] = v.timestampValue;
else obj[k] = null;
}
return obj;
}

async function criarPerfil() {
await chamarFirestore(`${FS_URL}/usuarios/${sessao.uid}`, {
method: 'PATCH',
body: JSON.stringify({
fields: {
nome: { stringValue: sessao.nome },
email: { stringValue: sessao.email },
pontos: { integerValue: '0' },
partidas: { integerValue: '0' },
criadoEm: { timestampValue: new Date().toISOString() },
},
}),
});
}

async function buscarPerfil() {
if (!sessao) return null;
const d = await chamarFirestore(`${FS_URL}/usuarios/${sessao.uid}`);
return d ? lerCampos(d.fields) : null;
}

async function registrarPartida(pontos) {
if (!sessao) return;
await chamarFirestore(`${FS_URL}:commit`, {
method: 'POST',
body: JSON.stringify({
writes: [
{
update: {
name: `${DB_PATH}/usuarios/${sessao.uid}`,
fields: {
nome: { stringValue: sessao.nome },
email: { stringValue: sessao.email },
},
},
updateMask: { fieldPaths: ['nome', 'email'] },
updateTransforms: [
{ fieldPath: 'pontos', increment: { integerValue: String(pontos) } },
{ fieldPath: 'partidas', increment: { integerValue: '1' } },
{ fieldPath: 'atualizadoEm', setToServerValue: 'REQUEST_TIME' },
],
},
],
}),
});
}

async function buscarRanking() {
const d = await chamarFirestore(`${FS_URL}:runQuery`, {
method: 'POST',
body: JSON.stringify({
structuredQuery: {
from: [{ collectionId: 'usuarios' }],
orderBy: [{ field: { fieldPath: 'pontos' }, direction: 'DESCENDING' }],
limit: 20,
},
}),
});
return (d || [])
.filter((item) => item.document)
.map((item) => ({
id: item.document.name.split('/').pop(),
...lerCampos(item.document.fields),
}));
}

// =====================================================================
// FUNÇÕES AUXILIARES
// =====================================================================
function avisar(titulo, mensagem) {
if (Platform.OS === 'web') {
window.alert(`${titulo}\n\n${mensagem}`);
} else {
Alert.alert(titulo, mensagem);
}
}

function traduzirErro(code) {
const erros = {
INVALID_EMAIL: 'E-mail inválido.',
EMAIL_NOT_FOUND: 'Usuário não encontrado.',
INVALID_PASSWORD: 'Senha incorreta.',
INVALID_LOGIN_CREDENTIALS: 'E-mail ou senha incorretos.',
EMAIL_EXISTS: 'Este e-mail já está cadastrado.',
WEAK_PASSWORD: 'A senha precisa ter pelo menos 6 caracteres.',
TOO_MANY_ATTEMPTS_TRY_LATER: 'Muitas tentativas. Aguarde um pouco e tente novamente.',
USER_DISABLED: 'Esta conta foi desativada.',
MISSING_EMAIL: 'Informe o e-mail.',
MISSING_PASSWORD: 'Informe a senha.',
OPERATION_NOT_ALLOWED: 'Ative o login por E-mail/senha no console do Firebase.',
CONFIGURATION_NOT_FOUND: 'Ative o Authentication (E-mail/senha) no console do Firebase.',
API: 'API key inválida. Confira o firebaseConfig no App.js.',
};
if (!code) return 'Falha de conexão. Verifique sua internet.';
return erros[code] || `Ocorreu um erro (${code}).`;
}

function embaralhar(lista) {
const copia = [...lista];
for (let i = copia.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[copia[i], copia[j]] = [copia[j], copia[i]];
}
return copia;
}

// =====================================================================
// COMPONENTES REUTILIZÁVEIS
// =====================================================================
function Botao({ titulo, onPress, variante = 'primario', carregando, desabilitado, estilo }) {
const estilos = {
primario: styles.botaoPrimario,
secundario: styles.botaoSecundario,
perigo: styles.botaoPerigo,
};
return (
<TouchableOpacity
style={[styles.botao, estilos[variante], (desabilitado || carregando) && { opacity: 0.6 }, estilo]}
onPress={onPress}
disabled={desabilitado || carregando}
activeOpacity={0.8}>
{carregando ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>{titulo}</Text>}
</TouchableOpacity>
);
}

function Campo(props) {
return <TextInput placeholderTextColor="#8a8fa8" style={styles.input} {...props} />;
}

// =====================================================================
// TELA 1 — LOGIN
// =====================================================================
function TelaLogin({ onCadastrar }) {
const [email, setEmail] = useState('');
const [senha, setSenha] = useState('');
const [carregando, setCarregando] = useState(false);

const [modalVisivel, setModalVisivel] = useState(false);
const [emailReset, setEmailReset] = useState('');
const [enviando, setEnviando] = useState(false);

async function entrar() {
if (!email.trim() || !senha) {
avisar('Atenção', 'Preencha e-mail e senha.');
return;
}
setCarregando(true);
try {
await entrarComEmail(email.trim(), senha);
} catch (e) {
avisar('Erro ao entrar', traduzirErro(e.code));
setCarregando(false);
}
}

async function recuperarSenha() {
if (!emailReset.trim()) {
avisar('Atenção', 'Digite o e-mail cadastrado.');
return;
}
setEnviando(true);
try {
await recuperarSenhaEmail(emailReset.trim());
avisar('E-mail enviado', 'Verifique sua caixa de entrada (e o spam) para redefinir a senha.');
setModalVisivel(false);
setEmailReset('');
} catch (e) {
avisar('Erro', traduzirErro(e.code));
} finally {
setEnviando(false);
}
}

return (
<KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
<ScrollView contentContainerStyle={styles.centro} keyboardShouldPersistTaps="handled">
<Text style={styles.logo}>🎮</Text>
<Text style={styles.titulo}>GameZone</Text>
<Text style={styles.subtitulo}>Entre para jogar e subir no ranking</Text>

<View style={styles.card}>
<Text style={styles.label}>E-mail</Text>
<Campo
placeholder="seuemail@exemplo.com"
value={email}
onChangeText={setEmail}
keyboardType="email-address"
autoCapitalize="none"
/>

<Text style={styles.label}>Senha</Text>
<Campo placeholder="••••••" value={senha} onChangeText={setSenha} secureTextEntry />

<TouchableOpacity
onPress={() => {
setEmailReset(email);
setModalVisivel(true);
}}>
<Text style={styles.link}>Esqueci a senha</Text>
</TouchableOpacity>

<Botao titulo="Entrar" onPress={entrar} carregando={carregando} />
<Botao titulo="Cadastrar" variante="secundario" onPress={onCadastrar} />
</View>
</ScrollView>

<Modal visible={modalVisivel} transparent animationType="fade" onRequestClose={() => setModalVisivel(false)}>
<View style={styles.modalFundo}>
<View style={styles.modalCaixa}>
<Text style={styles.modalTitulo}>Recuperar senha</Text>
<Text style={styles.modalTexto}>
Informe seu e-mail e enviaremos um link para você criar uma nova senha.
</Text>
<Campo
placeholder="seuemail@exemplo.com"
value={emailReset}
onChangeText={setEmailReset}
keyboardType="email-address"
autoCapitalize="none"
/>
<Botao titulo="Enviar link" onPress={recuperarSenha} carregando={enviando} />
<Botao titulo="Cancelar" variante="secundario" onPress={() => setModalVisivel(false)} />
</View>
</View>
</Modal>
</KeyboardAvoidingView>
);
}

// =====================================================================
// TELA 4 — CADASTRO (ligada à tela de login)
// =====================================================================
function TelaCadastro({ onVoltar }) {
const [nome, setNome] = useState('');
const [email, setEmail] = useState('');
const [senha, setSenha] = useState('');
const [confirmar, setConfirmar] = useState('');
const [carregando, setCarregando] = useState(false);

async function cadastrar() {
if (!nome.trim() || !email.trim() || !senha || !confirmar) {
avisar('Atenção', 'Preencha todos os campos.');
return;
}
if (senha.length < 6) {
avisar('Atenção', 'A senha precisa ter pelo menos 6 caracteres.');
return;
}
if (senha !== confirmar) {
avisar('Atenção', 'As senhas não coincidem.');
return;
}
setCarregando(true);
try {
await cadastrarUsuario(nome.trim(), email.trim(), senha);
} catch (e) {
avisar('Erro no cadastro', traduzirErro(e.code));
setCarregando(false);
}
}

return (
<KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
<ScrollView contentContainerStyle={styles.centro} keyboardShouldPersistTaps="handled">
<Text style={styles.titulo}>Criar conta</Text>
<Text style={styles.subtitulo}>Cadastre-se para começar a jogar</Text>

<View style={styles.card}>
<Text style={styles.label}>Nome de jogador</Text>
<Campo placeholder="Ex.: Mestre do Quiz" value={nome} onChangeText={setNome} />

<Text style={styles.label}>E-mail</Text>
<Campo
placeholder="seuemail@exemplo.com"
value={email}
onChangeText={setEmail}
keyboardType="email-address"
autoCapitalize="none"
/>

<Text style={styles.label}>Senha</Text>
<Campo placeholder="Mínimo 6 caracteres" value={senha} onChangeText={setSenha} secureTextEntry />

<Text style={styles.label}>Confirmar senha</Text>
<Campo placeholder="Repita a senha" value={confirmar} onChangeText={setConfirmar} secureTextEntry />

<Botao titulo="Cadastrar" onPress={cadastrar} carregando={carregando} />
<TouchableOpacity onPress={onVoltar}>
<Text style={[styles.link, { textAlign: 'center', marginTop: 8 }]}>
Já tem conta? Voltar para o login
</Text>
</TouchableOpacity>
</View>
</ScrollView>
</KeyboardAvoidingView>
);
}

// =====================================================================
// TELA 2 — JOGAR (menu de jogos)
// =====================================================================
const JOGOS = [
{ id: 'quiz', nome: 'Quiz', emoji: '❓', descricao: '5 perguntas • 10 pts por acerto', cor: '#6c5ce7' },
{ id: 'velha', nome: 'Jogo da Velha', emoji: '⭕', descricao: 'Contra o computador • Vitória 30 pts', cor: '#00b894' },
{ id: 'naval', nome: 'Batalha Naval', emoji: '🚢', descricao: 'Afunde a frota • até 100+ pts', cor: '#0984e3' },
];

function TelaJogar() {
const [perfil, setPerfil] = useState(null);
const [jogo, setJogo] = useState(null);

async function carregarPerfil() {
try {
setPerfil(await buscarPerfil());
} catch (e) {
console.log('Erro perfil:', e);
}
}

useEffect(() => {
carregarPerfil();
}, []);

async function salvarPontos(pontos) {
try {
await registrarPartida(pontos);
await carregarPerfil();
} catch (e) {
avisar('Erro', 'Não foi possível salvar a pontuação: ' + e.message);
}
}

if (jogo) {
const props = { onVoltar: () => setJogo(null), onFim: salvarPontos };
if (jogo === 'quiz') return <Quiz {...props} />;
if (jogo === 'velha') return <JogoDaVelha {...props} />;
if (jogo === 'naval') return <BatalhaNaval {...props} />;
}

return (
<ScrollView contentContainerStyle={styles.pagina}>
<View style={styles.placar}>
<View style={{ alignItems: 'center' }}>
<Text style={styles.placarNumero}>{perfil?.pontos ?? 0}</Text>
<Text style={styles.placarLabel}>pontos</Text>
</View>
<View style={styles.divisor} />
<View style={{ alignItems: 'center' }}>
<Text style={styles.placarNumero}>{perfil?.partidas ?? 0}</Text>
<Text style={styles.placarLabel}>partidas</Text>
</View>
</View>

<Text style={styles.secao}>Escolha um jogo</Text>

{JOGOS.map((j) => (
<TouchableOpacity
key={j.id}
style={[styles.cardJogo, { borderLeftColor: j.cor }]}
onPress={() => setJogo(j.id)}
activeOpacity={0.85}>
<Text style={styles.cardJogoEmoji}>{j.emoji}</Text>
<View style={{ flex: 1 }}>
<Text style={styles.cardJogoNome}>{j.nome}</Text>
<Text style={styles.cardJogoDesc}>{j.descricao}</Text>
</View>
<Text style={{ color: j.cor, fontSize: 22, fontWeight: 'bold' }}>›</Text>
</TouchableOpacity>
))}
</ScrollView>
);
}

function TelaFimDeJogo({ titulo, pontos, onReiniciar, onVoltar }) {
return (
<View style={styles.fimJogo}>
<Text style={styles.fimTitulo}>{titulo}</Text>
<Text style={styles.fimPontos}>+{pontos} pontos</Text>
<Text style={styles.subtitulo}>Pontuação enviada ao ranking ✅</Text>
<Botao titulo="Jogar novamente" onPress={onReiniciar} estilo={{ width: 240 }} />
<Botao titulo="Voltar ao menu" variante="secundario" onPress={onVoltar} estilo={{ width: 240 }} />
</View>
);
}

function CabecalhoJogo({ titulo, onVoltar }) {
return (
<View style={styles.cabecalhoJogo}>
<TouchableOpacity onPress={onVoltar}>
<Text style={styles.link}>‹ Voltar</Text>
</TouchableOpacity>
<Text style={styles.cabecalhoJogoTitulo}>{titulo}</Text>
<View style={{ width: 60 }} />
</View>
);
}

// ---------------------------------------------------------------------
// JOGO: QUIZ
// ---------------------------------------------------------------------
const PERGUNTAS = [
{ p: 'Qual é o maior planeta do Sistema Solar?', o: ['Terra', 'Júpiter', 'Saturno', 'Marte'], c: 1 },
{ p: 'Quantos lados tem um hexágono?', o: ['5', '6', '7', '8'], c: 1 },
{ p: 'Em que ano os portugueses chegaram ao Brasil?', o: ['1492', '1500', '1822', '1889'], c: 1 },
{ p: 'Qual é a fórmula química da água?', o: ['H2O', 'CO2', 'O2', 'NaCl'], c: 0 },
{ p: 'Qual linguagem é usada no React Native?', o: ['Python', 'Java', 'JavaScript', 'C#'], c: 2 },
{ p: 'Qual é a capital da Austrália?', o: ['Sydney', 'Melbourne', 'Canberra', 'Perth'], c: 2 },
{ p: 'Quanto é 7 x 8?', o: ['54', '56', '64', '48'], c: 1 },
{ p: 'Quem pintou a Mona Lisa?', o: ['Van Gogh', 'Picasso', 'Da Vinci', 'Michelangelo'], c: 2 },
{ p: 'Qual é o maior oceano da Terra?', o: ['Atlântico', 'Índico', 'Ártico', 'Pacífico'], c: 3 },
{ p: 'Quantos minutos tem uma hora?', o: ['30', '60', '90', '100'], c: 1 },
];

function Quiz({ onVoltar, onFim }) {
const [perguntas, setPerguntas] = useState(() => embaralhar(PERGUNTAS).slice(0, 5));
const [indice, setIndice] = useState(0);
const [acertos, setAcertos] = useState(0);
const [escolha, setEscolha] = useState(null);
const [pontosFinais, setPontosFinais] = useState(null);

const atual = perguntas[indice];

function responder(i) {
if (escolha !== null) return;
setEscolha(i);
if (i === atual.c) setAcertos((a) => a + 1);
}

function proxima() {
if (indice + 1 < perguntas.length) {
setIndice(indice + 1);
setEscolha(null);
} else {
const pontos = acertos * 10;
setPontosFinais(pontos);
onFim(pontos);
}
}

function reiniciar() {
setPerguntas(embaralhar(PERGUNTAS).slice(0, 5));
setIndice(0);
setAcertos(0);
setEscolha(null);
setPontosFinais(null);
}

if (pontosFinais !== null) {
return (
<TelaFimDeJogo
titulo={`Você acertou ${acertos} de ${perguntas.length}!`}
pontos={pontosFinais}
onReiniciar={reiniciar}
onVoltar={onVoltar}
/>
);
}

return (
<ScrollView contentContainerStyle={styles.pagina}>
<CabecalhoJogo titulo="Quiz" onVoltar={onVoltar} />
<Text style={styles.progresso}>
Pergunta {indice + 1} de {perguntas.length} • Acertos: {acertos}
</Text>
<View style={styles.card}>
<Text style={styles.pergunta}>{atual.p}</Text>
{atual.o.map((opcao, i) => {
let corFundo = '#2d3250';
if (escolha !== null) {
if (i === atual.c) corFundo = '#00b894';
else if (i === escolha) corFundo = '#d63031';
}
return (
<TouchableOpacity
key={i}
style={[styles.opcao, { backgroundColor: corFundo }]}
onPress={() => responder(i)}
disabled={escolha !== null}>
<Text style={styles.opcaoTexto}>{opcao}</Text>
</TouchableOpacity>
);
})}
{escolha !== null && (
<Botao titulo={indice + 1 < perguntas.length ? 'Próxima' : 'Ver resultado'} onPress={proxima} />
)}
</View>
</ScrollView>
);
}

// ---------------------------------------------------------------------
// JOGO: JOGO DA VELHA (você = X, computador = O)
// ---------------------------------------------------------------------
const LINHAS = [
[0, 1, 2], [3, 4, 5], [6, 7, 8],
[0, 3, 6], [1, 4, 7], [2, 5, 8],
[0, 4, 8], [2, 4, 6],
];

function vencedor(tab) {
for (const [a, b, c] of LINHAS) {
if (tab[a] && tab[a] === tab[b] && tab[a] === tab[c]) return tab[a];
}
return null;
}

function jogadaCPU(tab) {
const livres = tab.map((v, i) => (v ? null : i)).filter((v) => v !== null);
for (const simbolo of ['O', 'X']) {
for (const i of livres) {
const teste = [...tab];
teste[i] = simbolo;
if (vencedor(teste) === simbolo) return i;
}
}
if (!tab[4]) return 4;
const cantos = [0, 2, 6, 8].filter((i) => !tab[i]);
if (cantos.length) return cantos[Math.floor(Math.random() * cantos.length)];
return livres[Math.floor(Math.random() * livres.length)];
}

function JogoDaVelha({ onVoltar, onFim }) {
const [tabuleiro, setTabuleiro] = useState(Array(9).fill(null));
const [resultado, setResultado] = useState(null);

function finalizar(titulo, pontos) {
setResultado({ titulo, pontos });
onFim(pontos);
}

function jogar(i) {
if (tabuleiro[i] || resultado) return;
const novo = [...tabuleiro];
novo[i] = 'X';

if (vencedor(novo) === 'X') {
setTabuleiro(novo);
return finalizar('🏆 Você venceu!', 30);
}
if (novo.every(Boolean)) {
setTabuleiro(novo);
return finalizar('🤝 Empate!', 10);
}

novo[jogadaCPU(novo)] = 'O';
setTabuleiro(novo);

if (vencedor(novo) === 'O') return finalizar('💻 O computador venceu!', 0);
if (novo.every(Boolean)) return finalizar('🤝 Empate!', 10);
}

function reiniciar() {
setTabuleiro(Array(9).fill(null));
setResultado(null);
}

return (
<ScrollView contentContainerStyle={styles.pagina}>
<CabecalhoJogo titulo="Jogo da Velha" onVoltar={onVoltar} />
<Text style={styles.progresso}>{resultado ? resultado.titulo : 'Sua vez! Você é o X'}</Text>

<View style={styles.velhaGrade}>
{tabuleiro.map((valor, i) => (
<TouchableOpacity key={i} style={styles.velhaCelula} onPress={() => jogar(i)} activeOpacity={0.7}>
<Text style={[styles.velhaTexto, { color: valor === 'X' ? '#74b9ff' : '#ff7675' }]}>{valor}</Text>
</TouchableOpacity>
))}
</View>

{resultado && (
<View style={{ alignItems: 'center', marginTop: 16 }}>
<Text style={styles.fimPontos}>+{resultado.pontos} pontos</Text>
<Botao titulo="Jogar novamente" onPress={reiniciar} estilo={{ width: 240 }} />
<Botao titulo="Voltar ao menu" variante="secundario" onPress={onVoltar} estilo={{ width: 240 }} />
</View>
)}
</ScrollView>
);
}

// ---------------------------------------------------------------------
// JOGO: BATALHA NAVAL (6x6, 4 navios, 18 tiros)
// ---------------------------------------------------------------------
const TAM = 6;
const NAVIOS = [3, 2, 2, 1];
const TIROS_MAX = 18;

function gerarNavios() {
const ocupadas = new Set();
for (const tamanho of NAVIOS) {
let colocado = false;
while (!colocado) {
const horizontal = Math.random() < 0.5;
const linha = Math.floor(Math.random() * (horizontal ? TAM : TAM - tamanho + 1));
const coluna = Math.floor(Math.random() * (horizontal ? TAM - tamanho + 1 : TAM));
const celulas = [];
for (let k = 0; k < tamanho; k++) {
const l = horizontal ? linha : linha + k;
const c = horizontal ? coluna + k : coluna;
celulas.push(l * TAM + c);
}
if (celulas.every((x) => !ocupadas.has(x))) {
celulas.forEach((x) => ocupadas.add(x));
colocado = true;
}
}
}
return [...ocupadas];
}

function BatalhaNaval({ onVoltar, onFim }) {
const [navios, setNavios] = useState(gerarNavios);
const [tiros, setTiros] = useState(Array(TAM * TAM).fill(null));
const [restantes, setRestantes] = useState(TIROS_MAX);
const [resultado, setResultado] = useState(null);

const acertos = tiros.filter((t) => t === 'acerto').length;

function atirar(i) {
if (resultado || tiros[i]) return;
const novos = [...tiros];
novos[i] = navios.includes(i) ? 'acerto' : 'agua';
const novosRestantes = restantes - 1;
const novosAcertos = novos.filter((t) => t === 'acerto').length;

setTiros(novos);
setRestantes(novosRestantes);

if (novosAcertos === navios.length) {
const pontos = novosAcertos * 5 + 50 + novosRestantes * 2;
setResultado({ titulo: '🏆 Frota inimiga afundada!', pontos });
onFim(pontos);
} else if (novosRestantes === 0) {
const pontos = novosAcertos * 5;
setResultado({ titulo: '💥 Acabaram seus tiros!', pontos });
onFim(pontos);
}
}

function reiniciar() {
setNavios(gerarNavios());
setTiros(Array(TAM * TAM).fill(null));
setRestantes(TIROS_MAX);
setResultado(null);
}

return (
<ScrollView contentContainerStyle={styles.pagina}>
<CabecalhoJogo titulo="Batalha Naval" onVoltar={onVoltar} />
<Text style={styles.progresso}>
{resultado ? resultado.titulo : `Tiros: ${restantes} • Acertos: ${acertos}/${navios.length}`}
</Text>

<View style={styles.navalGrade}>
{tiros.map((t, i) => {
const temNavio = navios.includes(i);
let fundo = '#1e3a5f';
let simbolo = '';
if (t === 'agua') {
fundo = '#2d3250';
simbolo = '🌊';
} else if (t === 'acerto') {
fundo = '#d63031';
simbolo = '💥';
} else if (resultado && temNavio) {
fundo = '#636e72';
simbolo = '🚢';
}
return (
<TouchableOpacity
key={i}
style={[styles.navalCelula, { backgroundColor: fundo }]}
onPress={() => atirar(i)}
activeOpacity={0.7}>
<Text style={{ fontSize: 18 }}>{simbolo}</Text>
</TouchableOpacity>
);
})}
</View>

<Text style={[styles.cardJogoDesc, { textAlign: 'center', marginTop: 10 }]}>
Navios escondidos: 1 de 3 casas, 2 de 2 casas e 1 de 1 casa.
</Text>

{resultado && (
<View style={{ alignItems: 'center', marginTop: 16 }}>
<Text style={styles.fimPontos}>+{resultado.pontos} pontos</Text>
<Botao titulo="Jogar novamente" onPress={reiniciar} estilo={{ width: 240 }} />
<Botao titulo="Voltar ao menu" variante="secundario" onPress={onVoltar} estilo={{ width: 240 }} />
</View>
)}
</ScrollView>
);
}

// =====================================================================
// TELA 3 — RANKING
// =====================================================================
function TelaRanking({ meuId }) {
const [lista, setLista] = useState([]);
const [carregando, setCarregando] = useState(true);
const [atualizando, setAtualizando] = useState(false);

async function carregar(puxou) {
if (puxou) setAtualizando(true);
try {
setLista(await buscarRanking());
} catch (e) {
avisar('Erro ao carregar ranking', e.message);
} finally {
setCarregando(false);
setAtualizando(false);
}
}

useEffect(() => {
carregar(false);
}, []);

const medalhas = ['🥇', '🥈', '🥉'];

return (
<ScrollView
contentContainerStyle={styles.pagina}
refreshControl={<RefreshControl refreshing={atualizando} onRefresh={() => carregar(true)} tintColor="#fff" />}>
<Text style={styles.titulo}>🏆 Ranking</Text>
<Text style={styles.subtitulo}>Os principais jogadores</Text>

{carregando ? (
<ActivityIndicator size="large" color="#6c5ce7" style={{ marginTop: 30 }} />
) : lista.length === 0 ? (
<Text style={[styles.subtitulo, { marginTop: 30 }]}>Nenhum jogador ainda. Seja o primeiro!</Text>
) : (
lista.map((jogador, i) => (
<View key={jogador.id} style={[styles.itemRanking, jogador.id === meuId && styles.itemRankingEu]}>
<Text style={styles.posicao}>{medalhas[i] || `${i + 1}º`}</Text>
<View style={{ flex: 1 }}>
<Text style={styles.nomeRanking}>
{jogador.nome || 'Jogador'} {jogador.id === meuId ? '(você)' : ''}
</Text>
<Text style={styles.cardJogoDesc}>{jogador.partidas || 0} partidas</Text>
</View>
<Text style={styles.pontosRanking}>{jogador.pontos || 0} pts</Text>
</View>
))
)}

{!carregando && (
<Botao titulo="Atualizar ranking" variante="secundario" onPress={() => carregar(true)} carregando={atualizando} />
)}
</ScrollView>
);
}

// =====================================================================
// APP PRINCIPAL
// =====================================================================
export default function App() {
const [usuario, setUsuario] = useState(undefined); // undefined = carregando
const [telaAuth, setTelaAuth] = useState('login');
const [aba, setAba] = useState('jogar');

useEffect(() => {
const cancelar = ouvirSessao((s) => {
setUsuario(s ? { ...s } : null);
if (!s) {
setTelaAuth('login');
setAba('jogar');
}
});
restaurarSessao();
return cancelar;
}, []);

if (usuario === undefined) {
return (
<View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
<ActivityIndicator size="large" color="#6c5ce7" />
</View>
);
}

if (!usuario) {
return (
<View style={styles.container}>
<StatusBar barStyle="light-content" />
{telaAuth === 'login' ? (
<TelaLogin onCadastrar={() => setTelaAuth('cadastro')} />
) : (
<TelaCadastro onVoltar={() => setTelaAuth('login')} />
)}
</View>
);
}

return (
<View style={styles.container}>
<StatusBar barStyle="light-content" />

<View style={styles.header}>
<Text style={styles.headerTexto} numberOfLines={1}>
Olá, {usuario.nome} 👋
</Text>
<TouchableOpacity onPress={sairDaConta}>
<Text style={styles.sair}>Sair</Text>
</TouchableOpacity>
</View>

<View style={{ flex: 1 }}>
{aba === 'jogar' ? <TelaJogar /> : <TelaRanking meuId={usuario.uid} />}
</View>

<View style={styles.tabBar}>
<TouchableOpacity style={styles.tab} onPress={() => setAba('jogar')}>
<Text style={styles.tabIcone}>🎮</Text>
<Text style={[styles.tabTexto, aba === 'jogar' && styles.tabAtiva]}>Jogar</Text>
</TouchableOpacity>
<TouchableOpacity style={styles.tab} onPress={() => setAba('ranking')}>
<Text style={styles.tabIcone}>🏆</Text>
<Text style={[styles.tabTexto, aba === 'ranking' && styles.tabAtiva]}>Ranking</Text>
</TouchableOpacity>
</View>
</View>
);
}

// =====================================================================
// ESTILOS
// =====================================================================
const styles = StyleSheet.create({
container: {
flex: 1,
backgroundColor: '#141729',
paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : Platform.OS === 'ios' ? 50 : 0,
},
centro: { flexGrow: 1, justifyContent: 'center', padding: 24 },
pagina: { padding: 20, paddingBottom: 40 },
logo: { fontSize: 60, textAlign: 'center' },
titulo: { fontSize: 28, fontWeight: 'bold', color: '#fff', textAlign: 'center' },
subtitulo: { fontSize: 14, color: '#a0a6c4', textAlign: 'center', marginTop: 4, marginBottom: 20 },
card: { backgroundColor: '#1f2340', borderRadius: 16, padding: 20 },
label: { color: '#cfd3ec', fontSize: 14, marginBottom: 6, fontWeight: '600' },
input: {
backgroundColor: '#2d3250',
color: '#fff',
borderRadius: 10,
paddingHorizontal: 14,
paddingVertical: 12,
fontSize: 16,
marginBottom: 14,
},
link: { color: '#a29bfe', fontWeight: '600', marginBottom: 14, textAlign: 'right' },
botao: { borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
botaoPrimario: { backgroundColor: '#6c5ce7' },
botaoSecundario: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: '#6c5ce7' },
botaoPerigo: { backgroundColor: '#d63031' },
botaoTexto: { color: '#fff', fontWeight: 'bold', fontSize: 16 },

modalFundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 },
modalCaixa: { backgroundColor: '#1f2340', borderRadius: 16, padding: 20 },
modalTitulo: { color: '#fff', fontSize: 20, fontWeight: 'bold', marginBottom: 8 },
modalTexto: { color: '#a0a6c4', marginBottom: 16 },

header: {
flexDirection: 'row',
justifyContent: 'space-between',
alignItems: 'center',
paddingHorizontal: 20,
paddingVertical: 14,
borderBottomWidth: 1,
borderBottomColor: '#262a4a',
},
headerTexto: { color: '#fff', fontSize: 16, fontWeight: '600', flex: 1, marginRight: 10 },
sair: { color: '#ff7675', fontWeight: 'bold' },

tabBar: {
flexDirection: 'row',
borderTopWidth: 1,
borderTopColor: '#262a4a',
backgroundColor: '#1a1d35',
paddingBottom: Platform.OS === 'ios' ? 24 : 8,
paddingTop: 8,
},
tab: { flex: 1, alignItems: 'center' },
tabIcone: { fontSize: 22 },
tabTexto: { color: '#8a8fa8', fontSize: 12, marginTop: 2 },
tabAtiva: { color: '#a29bfe', fontWeight: 'bold' },

placar: {
flexDirection: 'row',
justifyContent: 'space-around',
alignItems: 'center',
backgroundColor: '#6c5ce7',
borderRadius: 16,
padding: 20,
marginBottom: 24,
},
placarNumero: { color: '#fff', fontSize: 32, fontWeight: 'bold' },
placarLabel: { color: '#e0dcff', fontSize: 13 },
divisor: { width: 1, height: 40, backgroundColor: 'rgba(255,255,255,0.3)' },
secao: { color: '#fff', fontSize: 18, fontWeight: 'bold', marginBottom: 12 },

cardJogo: {
flexDirection: 'row',
alignItems: 'center',
backgroundColor: '#1f2340',
borderRadius: 14,
padding: 16,
marginBottom: 12,
borderLeftWidth: 5,
},
cardJogoEmoji: { fontSize: 34, marginRight: 14 },
cardJogoNome: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
cardJogoDesc: { color: '#a0a6c4', fontSize: 13, marginTop: 2 },

cabecalhoJogo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
cabecalhoJogoTitulo: { color: '#fff', fontSize: 20, fontWeight: 'bold' },
progresso: { color: '#cfd3ec', textAlign: 'center', marginBottom: 16, fontSize: 15 },

pergunta: { color: '#fff', fontSize: 19, fontWeight: 'bold', marginBottom: 16 },
opcao: { borderRadius: 10, padding: 14, marginBottom: 10 },
opcaoTexto: { color: '#fff', fontSize: 16 },

velhaGrade: { width: 282, flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center' },
velhaCelula: {
width: 90,
height: 90,
margin: 2,
backgroundColor: '#1f2340',
borderRadius: 10,
justifyContent: 'center',
alignItems: 'center',
},
velhaTexto: { fontSize: 44, fontWeight: 'bold' },

navalGrade: { width: TAM * 48, flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center' },
navalCelula: { width: 44, height: 44, margin: 2, borderRadius: 6, justifyContent: 'center', alignItems: 'center' },

fimJogo: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
fimTitulo: { color: '#fff', fontSize: 24, fontWeight: 'bold', textAlign: 'center' },
fimPontos: { color: '#55efc4', fontSize: 30, fontWeight: 'bold', marginVertical: 10 },

itemRanking: {
flexDirection: 'row',
alignItems: 'center',
backgroundColor: '#1f2340',
borderRadius: 12,
padding: 14,
marginBottom: 10,
},
itemRankingEu: { borderWidth: 2, borderColor: '#6c5ce7' },
posicao: { fontSize: 22, width: 46, color: '#fff', fontWeight: 'bold', textAlign: 'center' },
nomeRanking: { color: '#fff', fontSize: 16, fontWeight: '600' },
pontosRanking: { color: '#55efc4', fontSize: 16, fontWeight: 'bold' },
});