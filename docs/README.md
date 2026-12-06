# Documentação da Solução

# Documentação da Solução — GameZone

## 1. Descrição da solução

O GameZone é um aplicativo mobile desenvolvido com React Native e Expo, com o objetivo de oferecer uma plataforma de jogos interativos, cadastro de usuários e acompanhamento de pontuações por meio de um ranking.

A aplicação permite que os usuários criem suas contas, realizem login, participem de jogos e acompanhem seu desempenho.

## 2. Funcionalidades

- **Cadastro de usuários:** criação de contas com nome, e-mail e senha.
- **Autenticação:** login e gerenciamento de sessão dos usuários.
- **Jogos:** disponibilização de diferentes modalidades, incluindo Quiz, Jogo da Velha e Batalha Naval.
- **Pontuação:** contabilização dos pontos obtidos durante as partidas.
- **Ranking:** classificação dos jogadores com base na pontuação acumulada.
- **Persistência de dados:** armazenamento das informações dos usuários e resultados no Firebase Firestore.
- **Armazenamento local:** utilização do AsyncStorage para manter os dados da sessão no dispositivo.

## 3. Tecnologias utilizadas

| Tecnologia | Aplicação |
|---|---|
| React Native | Desenvolvimento da interface mobile |
| Expo SDK 54 | Ambiente de desenvolvimento e execução |
| JavaScript | Linguagem de programação |
| Firebase Authentication | Autenticação de usuários |
| Firebase Firestore | Armazenamento de dados e pontuações |
| AsyncStorage | Persistência local da sessão |

A comunicação com os serviços do Firebase é realizada por meio de requisições HTTP às APIs REST.

## 4. Organização do projeto

- `App.js`: contém a lógica principal, telas, jogos e integração com os serviços.
- `components/`: reúne componentes reutilizáveis da aplicação.
- `assets/`: armazena imagens e recursos visuais.
- `index.js`: ponto de entrada do aplicativo.
- `app.json`: configurações do projeto Expo.
- `package.json`: dependências e scripts de execução.

## 5. Execução do projeto

Para executar o aplicativo localmente, é necessário ter o Node.js instalado.

Na pasta do projeto, execute:

```bash
npm install
npx expo start
```

Em seguida, utilize o QR Code disponibilizado pelo Expo para abrir o aplicativo em um dispositivo compatível ou execute-o em um emulador.

## 6. Considerações finais

O GameZone integra recursos de autenticação, armazenamento em nuvem e jogos interativos em uma única aplicação mobile. A solução permite exercitar conceitos de desenvolvimento de aplicativos, gerenciamento de estado, integração com serviços externos e persistência de dados.
