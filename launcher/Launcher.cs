using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("MaisPedido AI")]
[assembly: System.Reflection.AssemblyProduct("MaisPedido AI")]
[assembly: System.Reflection.AssemblyDescription("Launcher de apresentacao do MaisPedido AI")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.0.0.0")]

namespace MaisPedidoLauncher
{
    // ---------------------------------------------------------------------
    // Conversa com a API local do MaisPedido.
    // ---------------------------------------------------------------------
    internal static class Api
    {
        public const string Base = "http://localhost:3001";

        public class Resultado
        {
            public bool Ok;
            public int Status;
            public string Corpo = "";
            public string Erro = "";
        }

        public static Resultado Enviar(string metodo, string caminho, string corpoJson, string token, int timeoutMs)
        {
            var resultado = new Resultado();
            try
            {
                var requisicao = (HttpWebRequest)WebRequest.Create(Base + caminho);
                requisicao.Method = metodo;
                requisicao.Timeout = timeoutMs;
                requisicao.ReadWriteTimeout = timeoutMs;
                requisicao.ContentType = "application/json";
                requisicao.Accept = "application/json";
                if (!string.IsNullOrEmpty(token)) requisicao.Headers["x-session-token"] = token;

                if (corpoJson != null)
                {
                    var bytes = Encoding.UTF8.GetBytes(corpoJson);
                    requisicao.ContentLength = bytes.Length;
                    using (var fluxo = requisicao.GetRequestStream()) fluxo.Write(bytes, 0, bytes.Length);
                }

                using (var resposta = (HttpWebResponse)requisicao.GetResponse())
                using (var leitor = new StreamReader(resposta.GetResponseStream(), Encoding.UTF8))
                {
                    resultado.Status = (int)resposta.StatusCode;
                    resultado.Corpo = leitor.ReadToEnd();
                    resultado.Ok = resultado.Status >= 200 && resultado.Status < 300;
                }
            }
            catch (WebException ex)
            {
                var resposta = ex.Response as HttpWebResponse;
                if (resposta != null)
                {
                    resultado.Status = (int)resposta.StatusCode;
                    using (var leitor = new StreamReader(resposta.GetResponseStream(), Encoding.UTF8)) resultado.Corpo = leitor.ReadToEnd();
                    resultado.Erro = ExtrairMensagem(resultado.Corpo);
                    if (string.IsNullOrEmpty(resultado.Erro)) resultado.Erro = "O serviço respondeu " + resultado.Status + ".";
                }
                else
                {
                    resultado.Erro = "Não foi possível falar com o serviço local.";
                }
            }
            catch (Exception ex)
            {
                resultado.Erro = ex.Message;
            }
            return resultado;
        }

        public static string ExtrairMensagem(string corpo)
        {
            if (string.IsNullOrEmpty(corpo)) return "";
            var achado = Regex.Match(corpo, "\"message\"\\s*:\\s*\"([^\"]*)\"");
            return achado.Success ? achado.Groups[1].Value : "";
        }

        public static string Extrair(string corpo, string campo)
        {
            if (string.IsNullOrEmpty(corpo)) return "";
            var achado = Regex.Match(corpo, "\"" + campo + "\"\\s*:\\s*\"([^\"]*)\"");
            return achado.Success ? achado.Groups[1].Value : "";
        }

        public static bool ServicoNoAr(string url)
        {
            try
            {
                var requisicao = (HttpWebRequest)WebRequest.Create(url);
                requisicao.Method = "GET";
                requisicao.Timeout = 2500;
                using (var resposta = (HttpWebResponse)requisicao.GetResponse()) return (int)resposta.StatusCode < 500;
            }
            catch (WebException ex)
            {
                var resposta = ex.Response as HttpWebResponse;
                if (resposta != null) return (int)resposta.StatusCode < 500;
                return false;
            }
            catch
            {
                return false;
            }
        }
    }

    // ---------------------------------------------------------------------
    // Sobe a API e a interface; encerra as duas ao fechar o launcher.
    // ---------------------------------------------------------------------
    internal static class Servicos
    {
        private static readonly List<Process> Filhos = new List<Process>();

        public static string RaizDoProjeto { get; private set; }
        public static string PortaWeb { get; set; }
        public static bool JaEstavaNoAr { get; private set; }

        public static string LocalizarRaiz()
        {
            var pasta = new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
            for (var i = 0; i < 6 && pasta != null; i++)
            {
                if (File.Exists(Path.Combine(pasta.FullName, "package.json"))) return pasta.FullName;
                pasta = pasta.Parent;
            }
            return null;
        }

        public static void Iniciar()
        {
            RaizDoProjeto = LocalizarRaiz();
            if (RaizDoProjeto == null) throw new InvalidOperationException("Não encontrei o package.json do MaisPedido a partir de " + AppDomain.CurrentDomain.BaseDirectory);

            var node = LocalizarNode();
            var tsx = Path.Combine(RaizDoProjeto, "node_modules", "tsx", "dist", "cli.mjs");
            var vite = Path.Combine(RaizDoProjeto, "node_modules", "vite", "bin", "vite.js");
            if (!File.Exists(tsx) || !File.Exists(vite)) throw new InvalidOperationException("Dependências ausentes. Rode \"npm install\" na pasta do projeto.");

            var apiJaEstavaNoAr = Api.ServicoNoAr(Api.Base + "/api/demo");
            var portaWebExistente = DescobrirPortaWeb();
            JaEstavaNoAr = apiJaEstavaNoAr && portaWebExistente != null;

            if (!apiJaEstavaNoAr) Abrir(node, new[] { tsx, "watch", "server/index.ts" });
            if (portaWebExistente == null)
            {
                PortaWeb = "5173";
                Abrir(node, new[] { vite });
            }
            else
            {
                PortaWeb = portaWebExistente;
            }
        }

        private static string LocalizarNode()
        {
            var caminhos = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "nodejs", "node.exe")
            };
            foreach (var caminho in caminhos) if (File.Exists(caminho)) return caminho;

            var noPath = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (var pasta in noPath.Split(';'))
            {
                try
                {
                    var candidato = Path.Combine(pasta.Trim(), "node.exe");
                    if (File.Exists(candidato)) return candidato;
                }
                catch { }
            }
            throw new InvalidOperationException("Não encontrei o Node.js instalado nesta máquina.");
        }

        private static void Abrir(string node, string[] argumentos)
        {
            var inicio = new ProcessStartInfo(node);
            // O .NET Framework não tem ArgumentList: montamos a linha com aspas,
            // que é o esperado pelo runtime do Node.
            var linha = new StringBuilder();
            foreach (var argumento in argumentos)
            {
                if (linha.Length > 0) linha.Append(' ');
                linha.Append('"').Append(argumento.Replace("\"", "\\\"")).Append('"');
            }
            inicio.Arguments = linha.ToString();
            inicio.WorkingDirectory = RaizDoProjeto;
            inicio.UseShellExecute = false;
            inicio.CreateNoWindow = true;
            inicio.RedirectStandardOutput = true;
            inicio.RedirectStandardError = true;
            inicio.EnvironmentVariables["MOSTRAR_CREDENCIAIS_DEMO"] = "1";

            var processo = new Process { StartInfo = inicio, EnableRaisingEvents = true };
            // Sem consumir a saída o buffer enche e o serviço trava ao escrever no console.
            processo.OutputDataReceived += (s, e) => { };
            processo.ErrorDataReceived += (s, e) => { };
            processo.Start();
            processo.BeginOutputReadLine();
            processo.BeginErrorReadLine();
            Filhos.Add(processo);
        }

        public static bool PortaEscutando(int porta)
        {
            try
            {
                using (var cliente = new TcpClient())
                {
                    var tarefa = cliente.ConnectAsync("127.0.0.1", porta);
                    return tarefa.Wait(300) && cliente.Connected;
                }
            }
            catch
            {
                return false;
            }
        }

        private static string DescobrirPortaWeb()
        {
            for (var porta = 5173; porta <= 5180; porta++) if (PortaEscutando(porta)) return porta.ToString();
            return null;
        }

        /// <summary>Espera os dois serviços responderem e devolve a URL da interface.</summary>
        public static async Task<string> EsperarProntoAsync(Action<string> status, int segundosLimite)
        {
            var limite = DateTime.UtcNow.AddSeconds(segundosLimite);
            var apiOk = false;
            var webOk = false;
            while (DateTime.UtcNow < limite)
            {
                if (!apiOk)
                {
                    status("Iniciando os serviços do MaisPedido...");
                    apiOk = await Task.Run(() => Api.ServicoNoAr(Api.Base + "/api/demo"));
                }
                if (apiOk && !webOk)
                {
                    status("Preparando a interface...");
                    var porta = DescobrirPortaWeb() ?? PortaWeb;
                    webOk = await Task.Run(() => Api.ServicoNoAr("http://localhost:" + porta + "/"));
                    if (webOk) PortaWeb = porta;
                }
                if (apiOk && webOk) return "http://localhost:" + PortaWeb;
                await Task.Delay(500);
            }
            throw new TimeoutException("Os serviços não responderam a tempo.");
        }

        public static void Encerrar()
        {
            // A lista contém somente processos iniciados por este launcher.
            // Serviços que já estavam ativos não são encerrados.
            foreach (var processo in Filhos)
            {
                try
                {
                    if (!processo.HasExited) processo.Kill();
                }
                catch { }
            }
            Filhos.Clear();
        }
    }

    // ---------------------------------------------------------------------
    // Janela do launcher: tela de login e, depois, o sistema embutido.
    // ---------------------------------------------------------------------
    public class JanelaPrincipal : Form
    {
        private const int WmNcHitTest = 0x0084;
        private const int HtClient = 1;
        private const int HtLeft = 10;
        private const int HtRight = 11;
        private const int HtTop = 12;
        private const int HtTopLeft = 13;
        private const int HtTopRight = 14;
        private const int HtBottom = 15;
        private const int HtBottomLeft = 16;
        private const int HtBottomRight = 17;
        private const int WmNcLButtonDown = 0x00A1;
        private const int HtCaption = 2;

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int atributo, ref int valor, int tamanho);

        private const int DwmwaBorderColor = 34;
        private const int DwmwaCaptionColor = 35;
        private const int DwmwaTextColor = 36;

        private readonly Color verdeEscuro = Color.FromArgb(113, 133, 67);
        private readonly Color escuro = Color.FromArgb(21, 32, 25);
        private readonly Color fundo = Color.FromArgb(247, 248, 245);
        private readonly Color cinza = Color.FromArgb(99, 112, 95);
        private readonly Color vermelho = Color.FromArgb(154, 59, 42);
        private readonly Color borda = Color.FromArgb(225, 231, 221);

        private TabControl abas;
        private TabPage paginaLogin;
        private TabPage paginaSistema;
        private Panel cartao;
        private TextBox campoEmail;
        private TextBox campoSenha;
        private Button botaoEntrar;
        private Button botaoDemo;
        private Label rotuloStatus;
        private Label rotuloErro;
        private Label rotuloDica;
        private WebView2 navegador;
        private TableLayoutPanel molduraJanela;
        private Panel barraTitulo;
        private Label tituloJanela;
        private Label statusJanela;
        private bool ocupado;

        public JanelaPrincipal()
        {
            Montar();
            StartPosition = FormStartPosition.CenterScreen;
            // Não exibe a antiga superfície WinForms durante o boot. A janela só
            // aparece quando o login React já terminou de carregar no WebView.
            Opacity = 0;
            ShowInTaskbar = false;
        }

        private void ExibirJanela()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            if (!Screen.AllScreens.Any(tela => tela.WorkingArea.IntersectsWith(Bounds)))
            {
                StartPosition = FormStartPosition.CenterScreen;
                CenterToScreen();
            }
            ShowInTaskbar = true;
            Opacity = 1;
            Show();
            BringToFront();
            Activate();
        }

        private void Montar()
        {
            Text = "MaisPedido AI";
            FormBorderStyle = FormBorderStyle.Sizable;
            ClientSize = new Size(1180, 760);
            MinimumSize = new Size(960, 640);
            BackColor = fundo;
            Font = new Font("Segoe UI", 9.75f);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            abas = new TabControl
            {
                Dock = DockStyle.Fill,
                Appearance = TabAppearance.FlatButtons,
                ItemSize = new Size(0, 1),
                SizeMode = TabSizeMode.Fixed
            };
            paginaLogin = new TabPage("login") { BackColor = fundo };
            paginaSistema = new TabPage("sistema") { BackColor = fundo };
            abas.TabPages.Add(paginaLogin);
            abas.TabPages.Add(paginaSistema);
            Controls.Add(abas);

            MontarLogin();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            AplicarCoresDaJanela();
        }

        private void AplicarCoresDaJanela()
        {
            try
            {
                var bordaJanela = ColorTranslator.ToWin32(Color.FromArgb(217, 224, 239));
                var fundoTitulo = ColorTranslator.ToWin32(Color.FromArgb(248, 249, 252));
                var textoTitulo = ColorTranslator.ToWin32(Color.FromArgb(45, 55, 78));
                DwmSetWindowAttribute(Handle, DwmwaBorderColor, ref bordaJanela, sizeof(int));
                DwmSetWindowAttribute(Handle, DwmwaCaptionColor, ref fundoTitulo, sizeof(int));
                DwmSetWindowAttribute(Handle, DwmwaTextColor, ref textoTitulo, sizeof(int));
            }
            catch
            {
                // Em versoes antigas do Windows, a barra nativa continua funcional
                // mesmo quando a personalizacao de cores nao esta disponivel.
            }
        }

        private void MontarBarraTitulo()
        {
            barraTitulo = new Panel { Dock = DockStyle.Top, Height = 38, BackColor = Color.FromArgb(248, 249, 252) };
            barraTitulo.Paint += (s, e) =>
            {
                using (var caneta = new Pen(Color.FromArgb(221, 226, 236)))
                    e.Graphics.DrawLine(caneta, 0, barraTitulo.Height - 1, barraTitulo.Width, barraTitulo.Height - 1);
            };

            var fechar = CriarControleJanela(Color.FromArgb(255, 95, 86), 16, "Fechar");
            var minimizar = CriarControleJanela(Color.FromArgb(255, 189, 46), 36, "Minimizar");
            var maximizar = CriarControleJanela(Color.FromArgb(39, 201, 63), 56, "Maximizar ou restaurar");
            fechar.Click += (s, e) => Close();
            minimizar.Click += (s, e) => WindowState = FormWindowState.Minimized;
            maximizar.Click += (s, e) => AlternarMaximizacao();

            tituloJanela = new Label
            {
                AutoSize = false,
                Dock = DockStyle.Fill,
                Text = "●  MaisPedido AI",
                TextAlign = ContentAlignment.MiddleCenter,
                Font = new Font("Segoe UI", 9f),
                ForeColor = Color.FromArgb(86, 96, 119),
                BackColor = Color.Transparent
            };
            statusJanela = new Label
            {
                AutoSize = false,
                Anchor = AnchorStyles.Top | AnchorStyles.Right,
                Size = new Size(138, 37),
                Location = new Point(ClientSize.Width - 151, 0),
                Text = "SISTEMA ONLINE",
                TextAlign = ContentAlignment.MiddleRight,
                Font = new Font("Segoe UI", 7f),
                ForeColor = Color.FromArgb(132, 142, 163),
                BackColor = Color.Transparent
            };

            barraTitulo.Controls.Add(tituloJanela);
            barraTitulo.Controls.Add(statusJanela);
            barraTitulo.Controls.Add(fechar);
            barraTitulo.Controls.Add(minimizar);
            barraTitulo.Controls.Add(maximizar);
            molduraJanela.Controls.Add(barraTitulo, 0, 0);

            MouseEventHandler arrastar = (s, e) =>
            {
                if (e.Button != MouseButtons.Left) return;
                ReleaseCapture();
                SendMessage(Handle, WmNcLButtonDown, (IntPtr)HtCaption, IntPtr.Zero);
            };
            barraTitulo.MouseDown += arrastar;
            tituloJanela.MouseDown += arrastar;
            statusJanela.MouseDown += arrastar;
            barraTitulo.DoubleClick += (s, e) => AlternarMaximizacao();
            tituloJanela.DoubleClick += (s, e) => AlternarMaximizacao();
        }

        private Panel CriarControleJanela(Color cor, int esquerda, string dica)
        {
            var controle = new Panel { Size = new Size(12, 12), Location = new Point(esquerda, 13), Cursor = Cursors.Hand, BackColor = Color.Transparent };
            controle.Paint += (s, e) =>
            {
                e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                using (var pincel = new SolidBrush(cor)) e.Graphics.FillEllipse(pincel, 0, 0, 11, 11);
                using (var caneta = new Pen(Color.FromArgb(28, 0, 0, 0))) e.Graphics.DrawEllipse(caneta, 0, 0, 11, 11);
            };
            new ToolTip { ShowAlways = true }.SetToolTip(controle, dica);
            return controle;
        }

        private void AlternarMaximizacao()
        {
            if (WindowState == FormWindowState.Maximized)
            {
                WindowState = FormWindowState.Normal;
                Padding = Padding.Empty;
            }
            else
            {
                MaximizedBounds = Screen.FromHandle(Handle).WorkingArea;
                WindowState = FormWindowState.Maximized;
            }
        }

        protected override void OnTextChanged(EventArgs e)
        {
            base.OnTextChanged(e);
            if (tituloJanela == null) return;
            var nome = Text ?? "MaisPedido AI";
            tituloJanela.Text = "●  " + nome.Replace(" — ", "  ·  ");
        }

        protected override void WndProc(ref Message m)
        {
            if (FormBorderStyle == FormBorderStyle.None && m.Msg == WmNcHitTest && WindowState == FormWindowState.Normal)
            {
                base.WndProc(ref m);
                if ((int)m.Result == HtClient)
                {
                    var ponto = PointToClient(Cursor.Position);
                    const int margem = 7;
                    var esquerda = ponto.X <= margem;
                    var direita = ponto.X >= ClientSize.Width - margem;
                    var topo = ponto.Y <= margem;
                    var baixo = ponto.Y >= ClientSize.Height - margem;
                    if (esquerda && topo) m.Result = (IntPtr)HtTopLeft;
                    else if (direita && topo) m.Result = (IntPtr)HtTopRight;
                    else if (esquerda && baixo) m.Result = (IntPtr)HtBottomLeft;
                    else if (direita && baixo) m.Result = (IntPtr)HtBottomRight;
                    else if (esquerda) m.Result = (IntPtr)HtLeft;
                    else if (direita) m.Result = (IntPtr)HtRight;
                    else if (topo) m.Result = (IntPtr)HtTop;
                    else if (baixo) m.Result = (IntPtr)HtBottom;
                }
                return;
            }
            base.WndProc(ref m);
        }

        private void MontarLogin()
        {
            cartao = new Panel { Size = new Size(440, 476), BackColor = Color.White };
            // O login real é exibido no WebView. Este cartão antigo fica oculto
            // enquanto os serviços locais terminam de iniciar.
            cartao.Visible = false;
            cartao.Paint += (s, e) => ControlPaint.DrawBorder(e.Graphics, cartao.ClientRectangle, borda, ButtonBorderStyle.Solid);

            var selo = new Label { Text = "●", Font = new Font("Segoe UI", 15f), ForeColor = verdeEscuro, AutoSize = true, Location = new Point(26, 26) };
            var marca = new Label { Text = "MaisPedido AI", Font = new Font("Segoe UI Semibold", 15f), ForeColor = escuro, AutoSize = true, Location = new Point(48, 26) };
            var titulo = new Label { Text = "Entre na sua conta.", Font = new Font("Georgia", 20f, FontStyle.Bold), ForeColor = escuro, AutoSize = true, Location = new Point(28, 84) };
            var legenda = new Label
            {
                Text = "Acesso ao ambiente de apresentação do MaisPedido AI.",
                ForeColor = cinza,
                AutoSize = false,
                Size = new Size(384, 36),
                Location = new Point(30, 128)
            };

            var etiquetaEmail = new Label { Text = "Email", Font = new Font("Segoe UI", 8.75f, FontStyle.Bold), ForeColor = escuro, AutoSize = true, Location = new Point(30, 178) };
            campoEmail = new TextBox { Location = new Point(30, 200), Size = new Size(378, 30), Font = new Font("Segoe UI", 11f), BorderStyle = BorderStyle.FixedSingle };

            var etiquetaSenha = new Label { Text = "Senha", Font = new Font("Segoe UI", 8.75f, FontStyle.Bold), ForeColor = escuro, AutoSize = true, Location = new Point(30, 244) };
            campoSenha = new TextBox { Location = new Point(30, 266), Size = new Size(378, 30), Font = new Font("Segoe UI", 11f), BorderStyle = BorderStyle.FixedSingle, UseSystemPasswordChar = true };

            rotuloErro = new Label { Text = "", ForeColor = vermelho, AutoSize = false, Size = new Size(378, 36), Location = new Point(30, 302), Visible = false };

            botaoEntrar = new Button
            {
                Text = "Entrar",
                Size = new Size(378, 44),
                Location = new Point(30, 340),
                BackColor = escuro,
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI Semibold", 10.5f),
                Cursor = Cursors.Hand
            };
            botaoEntrar.FlatAppearance.BorderSize = 0;
            botaoEntrar.Click += async (s, e) => await EntrarAsync();

            rotuloDica = new Label
            {
                Text = "",
                Font = new Font("Segoe UI", 8.5f, FontStyle.Bold),
                ForeColor = verdeEscuro,
                AutoSize = false,
                Size = new Size(378, 18),
                Location = new Point(30, 398),
                Visible = false
            };

            botaoDemo = new Button
            {
                Text = "Usar acesso de demonstração",
                Size = new Size(378, 33),
                Location = new Point(30, 420),
                BackColor = Color.White,
                ForeColor = escuro,
                FlatStyle = FlatStyle.Flat,
                Cursor = Cursors.Hand,
                Visible = false
            };
            botaoDemo.FlatAppearance.BorderColor = borda;
            botaoDemo.Click += async (s, e) => await PreencherDemoAsync();

            cartao.Controls.Add(selo);
            cartao.Controls.Add(marca);
            cartao.Controls.Add(titulo);
            cartao.Controls.Add(legenda);
            cartao.Controls.Add(etiquetaEmail);
            cartao.Controls.Add(campoEmail);
            cartao.Controls.Add(etiquetaSenha);
            cartao.Controls.Add(campoSenha);
            cartao.Controls.Add(rotuloErro);
            cartao.Controls.Add(botaoEntrar);
            cartao.Controls.Add(rotuloDica);
            cartao.Controls.Add(botaoDemo);

            rotuloStatus = new Label
            {
                Text = "Iniciando os serviços do MaisPedido...",
                ForeColor = cinza,
                AutoSize = false,
                Height = 22,
                TextAlign = ContentAlignment.MiddleCenter
            };

            paginaLogin.Controls.Add(cartao);
            paginaLogin.Controls.Add(rotuloStatus);
            paginaLogin.Resize += (s, e) => Centralizar();
            Centralizar();

            AcceptButton = botaoEntrar;
        }

        private void Centralizar()
        {
            if (cartao == null) return;
            cartao.Left = Math.Max(10, (paginaLogin.ClientSize.Width - cartao.Width) / 2);
            cartao.Top = Math.Max(30, (paginaLogin.ClientSize.Height - cartao.Height) / 2 - 24);
            rotuloStatus.Left = 0;
            rotuloStatus.Width = paginaLogin.ClientSize.Width;
            rotuloStatus.Top = Math.Min(paginaLogin.ClientSize.Height - 34, cartao.Bottom + 16);
        }

        /// <summary>Prepara a janela e sobe os serviços.</summary>
        public async Task IniciarAsync()
        {
            try
            {
                await Task.Run(() => Servicos.Iniciar());
            }
            catch (Exception ex)
            {
                rotuloStatus.Text = "Não foi possível iniciar os serviços.";
                MostrarErro(ex.Message);
                botaoEntrar.Enabled = false;
                ExibirJanela();
                return;
            }

            try
            {
                var endereco = await Servicos.EsperarProntoAsync(texto => rotuloStatus.Text = texto, 120);
                rotuloStatus.Text = "Abrindo o MaisPedido...";
                await AbrirLoginWebAsync(endereco);
            }
            catch (Exception ex)
            {
                rotuloStatus.Text = "Os serviços não responderam a tempo.";
                MostrarErro(ex.Message);
                ExibirJanela();
            }
        }

        private void MostrarErro(string mensagem)
        {
            rotuloErro.Text = mensagem;
            rotuloErro.Visible = !string.IsNullOrEmpty(mensagem);
        }

        private async Task CarregarCredenciaisDemoAsync()
        {
            var resposta = await Task.Run(() => Api.Enviar("GET", "/api/demo", null, null, 5000));
            if (!resposta.Ok) return;
            var email = Api.Extrair(resposta.Corpo, "email");
            var senha = Api.Extrair(resposta.Corpo, "password");
            if (string.IsNullOrEmpty(email) || string.IsNullOrEmpty(senha)) return;

            rotuloDica.Text = "Acesso de demonstração: " + email;
            rotuloDica.Visible = true;
            botaoDemo.Visible = true;
            botaoDemo.Tag = new[] { email, senha };
        }

        private async Task PreencherDemoAsync()
        {
            var dados = botaoDemo.Tag as string[];
            if (dados == null) return;
            campoEmail.Text = dados[0];
            campoSenha.Text = dados[1];
            MostrarErro("");
            // Preencher nunca deve autenticar sozinho: o usuário confirma em Entrar.
            await Task.CompletedTask;
        }

        private async Task EntrarAsync()
        {
            if (ocupado) return;
            var email = campoEmail.Text.Trim();
            var senha = campoSenha.Text;
            if (email.Length == 0 || senha.Length == 0)
            {
                MostrarErro("Informe email e senha para entrar.");
                return;
            }

            ocupado = true;
            botaoEntrar.Enabled = false;
            botaoDemo.Enabled = false;
            botaoEntrar.Text = "Entrando...";
            MostrarErro("");

            try
            {
                var corpo = "{\"email\":\"" + Escapar(email) + "\",\"password\":\"" + Escapar(senha) + "\"}";
                var resposta = await Task.Run(() => Api.Enviar("POST", "/api/auth/login", corpo, null, 20000));
                if (!resposta.Ok)
                {
                    MostrarErro(string.IsNullOrEmpty(resposta.Erro) ? "Não foi possível entrar." : resposta.Erro);
                    return;
                }

                var token = Api.Extrair(resposta.Corpo, "token");
                if (string.IsNullOrEmpty(token))
                {
                    MostrarErro("O serviço não devolveu uma sessão válida.");
                    return;
                }

                var nome = Api.Extrair(resposta.Corpo, "name");
                var id = Api.Extrair(resposta.Corpo, "id");
                var businessId = Api.Extrair(resposta.Corpo, "businessId");
                var criadoEm = Api.Extrair(resposta.Corpo, "createdAt");
                await AbrirSistemaAsync(email, nome, id, businessId, criadoEm, token);
            }
            catch (Exception ex)
            {
                MostrarErro(ex.Message);
            }
            finally
            {
                ocupado = false;
                botaoEntrar.Enabled = true;
                botaoDemo.Enabled = true;
                botaoEntrar.Text = "Entrar";
            }
        }

        private static string Escapar(string valor)
        {
            return valor.Replace("\\", "\\\\").Replace("\"", "\\\"");
        }

        private async Task GarantirNavegadorAsync()
        {
            if (navegador != null) return;
            var pastaDados = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MaisPedidoAI", "WebView");
            Directory.CreateDirectory(pastaDados);

            var ambiente = await CoreWebView2Environment.CreateAsync(null, pastaDados);
            navegador = new WebView2 { Dock = DockStyle.Fill };
            paginaSistema.Controls.Add(navegador);
            await navegador.EnsureCoreWebView2Async(ambiente);

            navegador.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            navegador.CoreWebView2.Settings.IsStatusBarEnabled = false;
            navegador.CoreWebView2.Settings.AreDevToolsEnabled = false;
            navegador.CoreWebView2.NewWindowRequested += (s, e) =>
            {
                e.Handled = true;
                try { Process.Start(e.Uri); } catch { }
            };
        }

        /// <summary>Abre sempre o login web com uma sessão limpa.</summary>
        private async Task AbrirLoginWebAsync(string endereco)
        {
            await GarantirNavegadorAsync();
            await NavegarEEsperarAsync(endereco + "/login");

            // O aplicativo desktop deve pedir login a cada abertura. Isso também
            // elimina sessões de versões antigas que restauravam o painel sozinhas.
            await navegador.CoreWebView2.ExecuteScriptAsync(
                "localStorage.removeItem('maispedido_session'); sessionStorage.removeItem('maispedido_session_expired'); 'ok'"
            );
            await NavegarEEsperarAsync(endereco + "/login");
            Text = "MaisPedido AI";
            abas.SelectedTab = paginaSistema;
            ExibirJanela();
        }

        /// <summary>Grava a sessão no armazenamento que a aplicação usa e entra no painel.</summary>
        private async Task AbrirSistemaAsync(string email, string nome, string id, string businessId, string criadoEm, string token)
        {
            await GarantirNavegadorAsync();
            var origem = "http://localhost:" + Servicos.PortaWeb;
            var sessao = "{\"id\":\"" + Escapar(id) + "\",\"name\":\"" + Escapar(nome) + "\",\"email\":\"" + Escapar(email.ToLowerInvariant()) +
                         "\",\"businessId\":\"" + Escapar(businessId) + "\",\"createdAt\":\"" + Escapar(criadoEm) + "\",\"token\":\"" + Escapar(token) + "\"}";
            var script = "localStorage.setItem('maispedido_session', JSON.stringify(" + sessao + ")); 'ok'";

            // O armazenamento só está acessível depois que a página da mesma origem carrega.
            await NavegarEEsperarAsync(origem + "/login");
            await navegador.CoreWebView2.ExecuteScriptAsync(script);

            Text = string.IsNullOrEmpty(nome) ? "MaisPedido AI" : "MaisPedido AI — " + nome;
            abas.SelectedTab = paginaSistema;
            navegador.CoreWebView2.Navigate(origem + "/dashboard");
        }

        /// <summary>Aproveita a sessão guardada no perfil do navegador, se ainda for válida.</summary>
        private async Task RestaurarSessaoAsync(string endereco)
        {
            await GarantirNavegadorAsync();
            await NavegarEEsperarAsync(endereco + "/login");

            string bruto;
            try
            {
                bruto = await navegador.CoreWebView2.ExecuteScriptAsync("localStorage.getItem('maispedido_session')");
            }
            catch
            {
                return;
            }

            var texto = Desembrulhar(bruto);
            if (string.IsNullOrEmpty(texto)) return;

            var token = Regex.Match(texto, "\"token\"\\s*:\\s*\"([^\"]+)\"").Groups[1].Value;
            if (string.IsNullOrEmpty(token)) return;

            var resposta = await Task.Run(() => Api.Enviar("GET", "/api/dashboard", null, token, 8000));
            if (!resposta.Ok) return;

            var nome = ExtrairAninhado(resposta.Corpo, "\"user\"", "name");
            Text = string.IsNullOrEmpty(nome) ? "MaisPedido AI" : "MaisPedido AI — " + nome;
            abas.SelectedTab = paginaSistema;
            navegador.CoreWebView2.Navigate(endereco + "/dashboard");
        }

        /// <summary>Pega um campo dentro de um objeto do JSON, sem precisar de biblioteca.</summary>
        private static string ExtrairAninhado(string corpo, string objeto, string campo)
        {
            var posicao = corpo.IndexOf(objeto, StringComparison.Ordinal);
            if (posicao < 0) return Api.Extrair(corpo, campo);
            var trecho = corpo.Substring(posicao);
            return Api.Extrair(trecho, campo);
        }

        private TaskCompletionSource<bool> navegacao;

        private async Task NavegarEEsperarAsync(string url)
        {
            navegacao = new TaskCompletionSource<bool>();
            EventHandler<CoreWebView2NavigationCompletedEventArgs> manipulador = null;
            manipulador = (s, e) =>
            {
                var alvo = navegacao;
                if (alvo != null) alvo.TrySetResult(true);
            };
            navegador.CoreWebView2.NavigationCompleted += manipulador;
            try
            {
                navegador.CoreWebView2.Navigate(url);
                await Task.WhenAny(navegacao.Task, Task.Delay(10000));
            }
            finally
            {
                navegador.CoreWebView2.NavigationCompleted -= manipulador;
            }
        }

        /// <summary>ExecuteScriptAsync devolve JSON: remove as aspas e desfaz os escapes.</summary>
        private static string Desembrulhar(string bruto)
        {
            if (string.IsNullOrEmpty(bruto) || bruto == "null") return null;
            var texto = bruto.Trim();
            if (texto.Length >= 2 && texto[0] == '"' && texto[texto.Length - 1] == '"') texto = texto.Substring(1, texto.Length - 2);
            return texto.Replace("\\\"", "\"").Replace("\\\\", "\\");
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            Servicos.Encerrar();
            base.OnFormClosing(e);
        }
    }

    internal static class Programa
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            ServicePointManager.DefaultConnectionLimit = 20;

            var janela = new JanelaPrincipal();
            janela.Shown += async (s, e) => await janela.IniciarAsync();
            Application.Run(janela);
        }
    }
}
