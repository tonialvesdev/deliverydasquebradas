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

    internal static class Mensagens
    {
        /// <summary>Ponto de tela enviado pelo Windows no lParam (WM_NCHITTEST), com sinal para monitores à esquerda.</summary>
        public static Point PontoDaMensagem(Message m)
        {
            var valor = m.LParam.ToInt64();
            return new Point((short)(valor & 0xFFFF), (short)((valor >> 16) & 0xFFFF));
        }
    }

    // ---------------------------------------------------------------------
    // Barra de título no estilo macOS. A janela não usa a moldura do Windows:
    // esta barra desenha os três botões, o título e cuida de arrastar a janela.
    // ---------------------------------------------------------------------
    internal sealed class BarraTituloMac : Control
    {
        public const int Altura = 38;
        private const int WmNcHitTest = 0x0084;
        private const int HtTransparent = -1;
        /// <summary>Faixa nas bordas que fica para a janela (redimensionar), não para a barra.</summary>
        private const int MargemRedimensionar = 5;

        private readonly Rectangle[] botoes =
        {
            new Rectangle(14, 13, 12, 12),  // fechar
            new Rectangle(34, 13, 12, 12),  // minimizar
            new Rectangle(54, 13, 12, 12)   // maximizar
        };
        private int pressionado = -1;
        private bool mouseNosBotoes;
        private bool escuro;
        private bool ativa = true;
        private Point inicioArraste;
        private bool podeArrastar;

        public event EventHandler Fechar;
        public event EventHandler Minimizar;
        public event EventHandler AlternarMaximizar;
        /// <summary>O usuário começou a arrastar: a janela assume o movimento.</summary>
        public event EventHandler Arrastar;

        /// <summary>Com a janela maximizada não há borda para redimensionar.</summary>
        public bool RedimensionarPelasBordas { get; set; }

        public BarraTituloMac()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            // A barra nunca recebe foco: clicar nela não tira o foco do WebView (outro processo).
            // Tirar o foco dele logo depois de restaurar a janela travava a interface.
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            Dock = DockStyle.Top;
            Height = Altura;
            Font = new Font("Segoe UI Semibold", 9.75f);
            AccessibleRole = AccessibleRole.TitleBar;
            RedimensionarPelasBordas = true;
        }

        public bool Escuro
        {
            get { return escuro; }
            set { if (escuro == value) return; escuro = value; Invalidate(); }
        }

        public bool Ativa
        {
            get { return ativa; }
            set { if (ativa == value) return; ativa = value; Invalidate(); }
        }

        public Color CorDeFundo { get { return escuro ? Color.FromArgb(42, 42, 45) : Color.FromArgb(242, 242, 244); } }
        public Color CorDaBorda { get { return escuro ? Color.FromArgb(22, 22, 24) : Color.FromArgb(214, 214, 218); } }

        protected override void OnTextChanged(EventArgs e)
        {
            base.OnTextChanged(e);
            Invalidate();
        }

        private int BotaoEm(Point ponto)
        {
            for (var i = 0; i < botoes.Length; i++)
            {
                var area = botoes[i];
                area.Inflate(3, 3);
                if (area.Contains(ponto)) return i;
            }
            return -1;
        }

        private static readonly Rectangle GrupoDosBotoes = new Rectangle(10, 9, 60, 20);

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            var sobre = GrupoDosBotoes.Contains(e.Location);
            if (sobre != mouseNosBotoes) { mouseNosBotoes = sobre; Invalidate(); }
            // O arraste só começa depois de alguns pixels: assim o duplo clique continua funcionando.
            if (podeArrastar && e.Button == MouseButtons.Left && (Math.Abs(e.X - inicioArraste.X) > 3 || Math.Abs(e.Y - inicioArraste.Y) > 3))
            {
                podeArrastar = false;
                if (Arrastar != null) Arrastar(this, EventArgs.Empty);
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (mouseNosBotoes) { mouseNosBotoes = false; Invalidate(); }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            pressionado = BotaoEm(e.Location);
            podeArrastar = pressionado < 0;
            inicioArraste = e.Location;
            Invalidate();
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            var botao = pressionado;
            pressionado = -1;
            podeArrastar = false;
            Invalidate();
            if (e.Button != MouseButtons.Left || botao < 0 || BotaoEm(e.Location) != botao) return;
            var evento = botao == 0 ? Fechar : botao == 1 ? Minimizar : AlternarMaximizar;
            if (evento == null) return;
            // Solta o mouse e executa depois que este clique termina: minimizar ou fechar a janela
            // no meio do tratamento do clique deixava a janela travada ao voltar.
            Capture = false;
            BeginInvoke((MethodInvoker)(() => evento(this, EventArgs.Empty)));
        }

        protected override void OnMouseDoubleClick(MouseEventArgs e)
        {
            base.OnMouseDoubleClick(e);
            // Como no Mac: duplo clique na barra (fora dos botões) maximiza ou restaura.
            if (e.Button == MouseButtons.Left && !GrupoDosBotoes.Contains(e.Location) && AlternarMaximizar != null)
            {
                Capture = false;
                BeginInvoke((MethodInvoker)(() => AlternarMaximizar(this, EventArgs.Empty)));
            }
        }

        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg != WmNcHitTest || !RedimensionarPelasBordas) return;
            // Nas bordas, a barra "some" para o clique chegar à janela, que redimensiona.
            var ponto = PointToClient(Mensagens.PontoDaMensagem(m));
            if (ponto.Y < MargemRedimensionar || ponto.X < MargemRedimensionar || ponto.X >= Width - MargemRedimensionar) m.Result = (IntPtr)HtTransparent;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.Clear(CorDeFundo);
            using (var caneta = new Pen(CorDaBorda)) g.DrawLine(caneta, 0, Height - 1, Width, Height - 1);
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;

            Color[] preenchimento = { Color.FromArgb(255, 95, 87), Color.FromArgb(254, 188, 46), Color.FromArgb(40, 200, 64) };
            Color[] contorno = { Color.FromArgb(226, 70, 63), Color.FromArgb(225, 161, 22), Color.FromArgb(20, 174, 43) };
            Color[] simbolo = { Color.FromArgb(77, 0, 0), Color.FromArgb(153, 87, 0), Color.FromArgb(0, 101, 0) };
            var apagado = !ativa && !mouseNosBotoes;
            for (var i = 0; i < botoes.Length; i++)
            {
                var area = botoes[i];
                var fundo = apagado ? (escuro ? Color.FromArgb(74, 74, 78) : Color.FromArgb(212, 212, 216)) : preenchimento[i];
                var borda = apagado ? (escuro ? Color.FromArgb(60, 60, 64) : Color.FromArgb(196, 196, 201)) : contorno[i];
                if (pressionado == i) fundo = ControlPaint.Dark(fundo, 0.1f);
                using (var pincel = new SolidBrush(fundo)) g.FillEllipse(pincel, area.X, area.Y, area.Width - 1, area.Height - 1);
                using (var caneta = new Pen(borda, 0.8f)) g.DrawEllipse(caneta, area.X, area.Y, area.Width - 1, area.Height - 1);
                if (!mouseNosBotoes) continue;
                // Símbolos só com o mouse sobre os botões, como no Mac.
                var cx = area.X + 5.5f; var cy = area.Y + 5.5f;
                using (var caneta = new Pen(simbolo[i], 1.3f))
                using (var pincel = new SolidBrush(simbolo[i]))
                {
                    if (i == 0) { g.DrawLine(caneta, cx - 2.4f, cy - 2.4f, cx + 2.4f, cy + 2.4f); g.DrawLine(caneta, cx + 2.4f, cy - 2.4f, cx - 2.4f, cy + 2.4f); }
                    else if (i == 1) g.DrawLine(caneta, cx - 2.8f, cy, cx + 2.8f, cy);
                    else
                    {
                        g.FillPolygon(pincel, new[] { new PointF(cx - 2.8f, cy + 2.8f), new PointF(cx - 2.8f, cy - 0.8f), new PointF(cx + 0.8f, cy + 2.8f) });
                        g.FillPolygon(pincel, new[] { new PointF(cx + 2.8f, cy - 2.8f), new PointF(cx + 2.8f, cy + 0.8f), new PointF(cx - 0.8f, cy - 2.8f) });
                    }
                }
            }

            // Título centralizado com o ícone do sistema (quadrado azul com "+").
            var titulo = string.IsNullOrEmpty(Text) ? "MaisPedido AI" : Text;
            var corTitulo = !ativa ? (escuro ? Color.FromArgb(125, 125, 132) : Color.FromArgb(154, 154, 160)) : (escuro ? Color.FromArgb(228, 228, 231) : Color.FromArgb(58, 58, 63));
            var tamanho = TextRenderer.MeasureText(g, titulo, Font, Size.Empty, TextFormatFlags.NoPadding);
            var largura = 16 + 7 + tamanho.Width;
            var x = Math.Max(80, (Width - largura) / 2);
            var icone = new Rectangle(x, (Height - 16) / 2, 16, 16);
            using (var caminho = new System.Drawing.Drawing2D.GraphicsPath())
            {
                caminho.AddArc(icone.X, icone.Y, 9, 9, 180, 90);
                caminho.AddArc(icone.Right - 9, icone.Y, 9, 9, 270, 90);
                caminho.AddArc(icone.Right - 9, icone.Bottom - 9, 9, 9, 0, 90);
                caminho.AddArc(icone.X, icone.Bottom - 9, 9, 9, 90, 90);
                caminho.CloseFigure();
                using (var pincel = new SolidBrush(ativa ? Color.FromArgb(50, 115, 255) : corTitulo)) g.FillPath(pincel, caminho);
            }
            using (var caneta = new Pen(Color.White, 1.6f))
            {
                g.DrawLine(caneta, icone.X + 8, icone.Y + 4.5f, icone.X + 8, icone.Y + 11.5f);
                g.DrawLine(caneta, icone.X + 4.5f, icone.Y + 8, icone.X + 11.5f, icone.Y + 8);
            }
            TextRenderer.DrawText(g, titulo, Font, new Point(icone.Right + 7, (Height - tamanho.Height) / 2), corTitulo, TextFormatFlags.NoPadding);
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
        private const int WmSysCommand = 0x0112;
        private const int ScMinimize = 0xF020;
        private const int WmClose = 0x0010;
        private const int HtCaption = 2;

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr janela, IntPtr depoisDe, int x, int y, int largura, int altura, uint opcoes);

        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr janela, int indice);

        [DllImport("user32.dll")]
        private static extern int SetWindowLong(IntPtr janela, int indice, int valor);

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int atributo, ref int valor, int tamanho);

        private const int DwmwaWindowCornerPreference = 33;
        private const int DwmwcpRound = 2;
        private const int WsMinimizeBox = 0x00020000;
        private const int WsMaximizeBox = 0x00010000;
        private const int WsSysMenu = 0x00080000;
        private const int WsThickFrame = 0x00040000;
        private const int WmNcCalcSize = 0x0083;
        private const uint SwpNoSize = 0x0001;
        private const uint SwpNoMove = 0x0002;
        private const uint SwpNoZOrder = 0x0004;
        private const uint SwpNoActivate = 0x0010;
        private const uint SwpFrameChanged = 0x0020;
        private const int GwlStyle = -16;
        private const int WmStyleChanging = 0x007C;

        [StructLayout(LayoutKind.Sequential)]
        private struct EstiloJanela
        {
            public int Antigo;
            public int Novo;
        }
        private FormWindowState estadoAnterior = FormWindowState.Normal;

        [StructLayout(LayoutKind.Sequential)]
        private struct Margens { public int Esquerda, Direita, Topo, Base; }

        [DllImport("dwmapi.dll")]
        private static extern int DwmExtendFrameIntoClientArea(IntPtr hwnd, ref Margens margens);
        /// <summary>Borda (em pixels) por onde a janela sem moldura é redimensionada.</summary>
        private const int BordaRedimensionar = 4;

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
        private BarraTituloMac barra;
        private bool ocupado;

        // Bandeja do Windows: fechar a janela só a esconde e o sistema segue rodando.
        private NotifyIcon bandeja;
        /// <summary>Só "Sair" na bandeja (ou o Windows desligando) encerra de verdade.</summary>
        private bool saindo;
        private bool avisoBandejaMostrado;
        private bool fechouPeloBotao;
        /// <summary>A janela já apareceu uma vez (antes disso o sistema ainda está carregando).</summary>
        private bool jaExibida;

        public JanelaPrincipal()
        {
            Montar();
            CriarBandeja();
            StartPosition = FormStartPosition.CenterScreen;
            // Não exibe a antiga superfície WinForms durante o boot. A janela só
            // aparece quando o login React já terminou de carregar no WebView.
            Opacity = 0;
            ShowInTaskbar = false;
        }

        private void ExibirJanela()
        {
            jaExibida = true;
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

        /// <summary>Ícone perto do relógio, com "Abrir" e "Sair". Clicar no ícone mostra a janela.</summary>
        private void CriarBandeja()
        {
            var menu = new ContextMenuStrip();
            var abrir = new ToolStripMenuItem("Abrir MaisPedido AI", null, (s, e) => MostrarDaBandeja());
            abrir.Font = new Font(abrir.Font, FontStyle.Bold);
            menu.Items.Add(abrir);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(new ToolStripMenuItem("Sair", null, (s, e) => SairDeVez()));
            bandeja = new NotifyIcon
            {
                Icon = Icon ?? SystemIcons.Application,
                Text = "MaisPedido AI",
                ContextMenuStrip = menu,
                Visible = true
            };
            bandeja.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) MostrarDaBandeja(); };
            bandeja.BalloonTipClicked += (s, e) => MostrarDaBandeja();
        }

        /// <summary>Volta a janela que estava escondida (ou minimizada). Durante o carregamento não faz nada.</summary>
        public void MostrarDaBandeja()
        {
            if (!jaExibida) return;
            ExibirJanela();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        }

        private void EsconderNaBandeja()
        {
            Hide();
            if (avisoBandejaMostrado) return;
            avisoBandejaMostrado = true;
            bandeja.ShowBalloonTip(6000, "O MaisPedido AI continua aberto",
                "Pedidos, avisos e impressão seguem funcionando. Para encerrar, clique com o botão direito neste ícone e escolha Sair.", ToolTipIcon.Info);
        }

        private void SairDeVez()
        {
            saindo = true;
            Close();
        }

        /// <summary>Pedido novo com a janela escondida ou minimizada: aviso do Windows na bandeja.</summary>
        private void AvisarPedido(string titulo, string texto)
        {
            if (Visible && WindowState != FormWindowState.Minimized) return;
            titulo = string.IsNullOrEmpty(titulo) ? "Novo pedido" : (titulo.Length > 60 ? titulo.Substring(0, 60) : titulo);
            texto = string.IsNullOrEmpty(texto) ? "Abra o MaisPedido AI para ver." : (texto.Length > 200 ? texto.Substring(0, 200) : texto);
            bandeja.ShowBalloonTip(8000, titulo, texto, ToolTipIcon.Info);
        }

        private void Montar()
        {
            Text = "MaisPedido AI";
            // Sem a moldura do Windows: a barra no estilo macOS (BarraTituloMac) faz esse papel.
            FormBorderStyle = FormBorderStyle.None;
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
            // A moldura do TabControl é pintada pelo Windows na cor do sistema e aparecia como
            // uma linha clara no modo noite. O contêiner recorta essa moldura: só a página aparece.
            var conteudo = new Panel { Dock = DockStyle.Fill };
            abas.Dock = DockStyle.None;
            conteudo.Controls.Add(abas);
            conteudo.Resize += (s, e) =>
            {
                var pagina = abas.DisplayRectangle;
                abas.SetBounds(-pagina.X, -pagina.Y,
                    conteudo.ClientSize.Width + abas.Width - pagina.Width,
                    conteudo.ClientSize.Height + abas.Height - pagina.Height);
            };
            Controls.Add(conteudo);

            barra = new BarraTituloMac { Text = Text };
            // Fechar: WM_CLOSE posto na fila, como o Windows faz no Alt+F4. Fechar de dentro do clique
            // (Close() ou SC_CLOSE) travava a janela se o foco tinha passado pelo WebView antes de minimizar.
            // O WinForms trata esse WM_CLOSE como "fechado pelo Gerenciador de Tarefas": a marca diz que foi o botão.
            barra.Fechar += (s, e) => { fechouPeloBotao = true; PostMessage(Handle, WmClose, IntPtr.Zero, IntPtr.Zero); };
            // Minimizar pelo comando de sistema, o mesmo caminho do botão nativo.
            barra.Minimizar += (s, e) => SendMessage(Handle, WmSysCommand, (IntPtr)ScMinimize, IntPtr.Zero);
            barra.AlternarMaximizar += (s, e) => AlternarMaximizacao();
            barra.Arrastar += (s, e) =>
            {
                ReleaseCapture();
                SendMessage(Handle, WmNcLButtonDown, (IntPtr)HtCaption, IntPtr.Zero);
            };
            // Adicionada depois do conteúdo para ser acomodada primeiro, no topo.
            Controls.Add(barra);
            AtualizarMoldura();

            MontarLogin();
        }

        protected override CreateParams CreateParams
        {
            get
            {
                // Mesmo sem moldura, a janela continua respondendo à barra de tarefas
                // (minimizar/restaurar) e aos atalhos do Windows (Win + setas).
                var parametros = base.CreateParams;
                parametros.Style |= WsMinimizeBox | WsMaximizeBox | WsSysMenu;
                return parametros;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // WS_THICKFRAME: sem ele o Windows ignora o redimensionamento pelas bordas e o Aero Snap.
            // Fica fora do CreateParams porque o WinForms descontaria essa moldura (que não é
            // desenhada, ver WM_NCCALCSIZE) e a janela cresceria 14 px a cada restauração.
            SetWindowLong(Handle, GwlStyle, GetWindowLong(Handle, GwlStyle) | WsThickFrame);
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SwpNoSize | SwpNoMove | SwpNoZOrder | SwpNoActivate | SwpFrameChanged);
            try
            {
                // Windows 11: cantos arredondados como numa janela do Mac. Em versões antigas é ignorado.
                var preferencia = DwmwcpRound;
                DwmSetWindowAttribute(Handle, DwmwaWindowCornerPreference, ref preferencia, sizeof(int));
                // Uma linha de "moldura" estendida devolve a sombra nativa à janela sem moldura.
                var margens = new Margens { Esquerda = 0, Direita = 0, Topo = 0, Base = 1 };
                DwmExtendFrameIntoClientArea(Handle, ref margens);
            }
            catch { }
        }

        /// <summary>Borda fina para redimensionar (some quando maximizada) na cor da barra.</summary>
        private void AtualizarMoldura()
        {
            if (barra == null) return;
            var maximizada = WindowState == FormWindowState.Maximized;
            Padding = maximizada ? Padding.Empty : new Padding(BordaRedimensionar, 0, BordaRedimensionar, BordaRedimensionar);
            barra.RedimensionarPelasBordas = !maximizada;
            BackColor = barra.CorDaBorda;
        }

        /// <summary>
        /// Sem a moldura nativa, o tamanho da janela é igual ao da área interna. Sem isto o
        /// WinForms desconta uma moldura que não existe: o conteúdo saía 14 px para fora da
        /// janela (a barra se deslocava e o clique nos botões falhava) e a janela crescia ao restaurar.
        /// </summary>
        protected override Size SizeFromClientSize(Size clientSize)
        {
            return clientSize;
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            AtualizarMoldura();
            var veioDeMinimizada = estadoAnterior == FormWindowState.Minimized && WindowState != FormWindowState.Minimized;
            estadoAnterior = WindowState;
            if (veioDeMinimizada && IsHandleCreated) BeginInvoke((MethodInvoker)RealinharFilhos);
        }

        /// <summary>
        /// Depois de minimizar com o foco no WebView, o Windows devolvia a barra e as abas
        /// deslocadas ~32000 px (a posição da janela minimizada) e a janela ficava vazia.
        /// Refaz o layout e reaplica a posição nativa de cada filho.
        /// </summary>
        private void RealinharFilhos()
        {
            if (WindowState == FormWindowState.Minimized) return;
            // Relê o tamanho real da janela: o guardado pelo WinForms às vezes ainda é o da restauração.
            UpdateBounds();
            PerformLayout();
            foreach (Control filho in Controls)
            {
                if (!filho.IsHandleCreated) continue;
                var b = filho.Bounds;
                SetWindowPos(filho.Handle, IntPtr.Zero, b.X, b.Y, b.Width, b.Height, SwpNoZOrder | SwpNoActivate);
            }
            Invalidate(true);
        }

        protected override void OnActivated(EventArgs e)
        {
            base.OnActivated(e);
            if (barra != null) barra.Ativa = true;
        }

        protected override void OnDeactivate(EventArgs e)
        {
            base.OnDeactivate(e);
            if (barra != null) barra.Ativa = false;
        }

        private void AlternarMaximizacao()
        {
            if (WindowState == FormWindowState.Maximized)
            {
                WindowState = FormWindowState.Normal;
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
            if (barra != null) barra.Text = Text;
        }

        protected override void WndProc(ref Message m)
        {
            // A janela inteira é área do app: a moldura do WS_THICKFRAME não é desenhada.
            if (m.Msg == WmNcCalcSize && m.WParam != IntPtr.Zero)
            {
                m.Result = IntPtr.Zero;
                return;
            }
            // O WinForms reaplica os estilos do CreateParams (ex.: ao mudar a opacidade); mantém o WS_THICKFRAME.
            if (m.Msg == WmStyleChanging && (int)m.WParam == GwlStyle)
            {
                var estilos = (EstiloJanela)Marshal.PtrToStructure(m.LParam, typeof(EstiloJanela));
                estilos.Novo |= WsThickFrame;
                Marshal.StructureToPtr(estilos, m.LParam, false);
            }
            if (FormBorderStyle == FormBorderStyle.None && m.Msg == WmNcHitTest && WindowState == FormWindowState.Normal)
            {
                base.WndProc(ref m);
                if ((int)m.Result == HtClient)
                {
                    var ponto = PointToClient(Mensagens.PontoDaMensagem(m));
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

            // Escondido na bandeja, o sistema não pode ficar lento: sem isto o navegador
            // desacelera a página e o som e o aviso de pedido novo atrasam.
            var opcoes = new CoreWebView2EnvironmentOptions("--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
            var ambiente = await CoreWebView2Environment.CreateAsync(null, pastaDados, opcoes);
            navegador = new WebView2 { Dock = DockStyle.Fill };
            paginaSistema.Controls.Add(navegador);
            await navegador.EnsureCoreWebView2Async(ambiente);

            navegador.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            navegador.CoreWebView2.Settings.IsStatusBarEnabled = false;
            navegador.CoreWebView2.Settings.AreDevToolsEnabled = false;
            // A barra acompanha o tema da página: um script avisa sempre que data-theme muda.
            // Roda antes do HTML existir, por isso só observa o <html> depois do DOMContentLoaded.
            await navegador.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(
                "(function(){var avisar=function(){try{window.chrome.webview.postMessage('tema:'+(document.documentElement.getAttribute('data-theme')==='dark'?'dark':'light'))}catch(e){}};" +
                "var iniciar=function(){avisar();new MutationObserver(avisar).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});};" +
                "if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',iniciar);else iniciar();})();");
            // Impressão direta: a página ganha window.maispedidoDesktop (a mesma ponte do app
            // Electron) para listar as impressoras do Windows e imprimir a comanda sem a janela de impressão.
            await navegador.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(ScriptPonteImpressao);
            navegador.CoreWebView2.WebMessageReceived += async (s, e) =>
            {
                string mensagem;
                try { mensagem = e.TryGetWebMessageAsString(); } catch { return; }
                if (mensagem == "tema:dark" || mensagem == "tema:light")
                {
                    barra.Escuro = mensagem == "tema:dark";
                    AtualizarMoldura();
                    return;
                }
                if (mensagem.StartsWith("{") && OrigemLocal(e.Source)) await ResponderImpressaoAsync(mensagem);
            };
            navegador.CoreWebView2.NewWindowRequested += (s, e) =>
            {
                e.Handled = true;
                try { Process.Start(e.Uri); } catch { }
            };
        }

        /// <summary>
        /// Ponte de impressão para a página. Cada pedido leva um id; a resposta volta pelo
        /// canal de mensagens do WebView2. Sem resposta em 60 s, a página recebe um erro.
        /// </summary>
        private const string ScriptPonteImpressao =
            "(function(){if(window.maispedidoDesktop||!window.chrome||!window.chrome.webview)return;var pendentes={},seq=0;" +
            "function pedir(tipo,dados,falha){return new Promise(function(resolver){var id=String(++seq);pendentes[id]=resolver;" +
            "var pedido={canal:'maispedido',tipo:tipo,id:id};for(var k in dados)pedido[k]=dados[k];window.chrome.webview.postMessage(JSON.stringify(pedido));" +
            "setTimeout(function(){if(pendentes[id]){delete pendentes[id];resolver(falha);}},60000);});}" +
            "window.chrome.webview.addEventListener('message',function(e){var d=e.data;if(!d||d.canal!=='maispedido'||!pendentes[d.id])return;var r=pendentes[d.id];delete pendentes[d.id];r(d.resultado);});" +
            "window.maispedidoDesktop={avisarTema:function(){}," +
            "listarImpressoras:function(){return pedir('listar',{},[]);}," +
            "imprimir:function(html,impressora){return pedir('imprimir',{html:String(html),deviceName:impressora?String(impressora):''},{ok:false,message:'O aplicativo não respondeu à impressão.'});}," +
            "avisarPedido:function(titulo,texto){try{window.chrome.webview.postMessage(JSON.stringify({canal:'maispedido',tipo:'pedido',id:'0',titulo:String(titulo),texto:String(texto)}));}catch(e){}}};})();";

        private WebView2 navegadorImpressao;
        private readonly System.Threading.SemaphoreSlim filaImpressao = new System.Threading.SemaphoreSlim(1, 1);

        /// <summary>Só a página do próprio sistema (servidor local) pode pedir impressão.</summary>
        private static bool OrigemLocal(string endereco)
        {
            Uri uri;
            return Uri.TryCreate(endereco, UriKind.Absolute, out uri) && (uri.Host == "127.0.0.1" || uri.Host == "localhost");
        }

        private async Task ResponderImpressaoAsync(string json)
        {
            var serializador = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = int.MaxValue };
            Dictionary<string, object> pedido;
            try { pedido = serializador.Deserialize<Dictionary<string, object>>(json); } catch { return; }
            object canal, tipo, id;
            if (pedido == null || !pedido.TryGetValue("canal", out canal) || (canal as string) != "maispedido" || !pedido.TryGetValue("tipo", out tipo) || !pedido.TryGetValue("id", out id)) return;

            if ((tipo as string) == "pedido")
            {
                object titulo, texto;
                pedido.TryGetValue("titulo", out titulo);
                pedido.TryGetValue("texto", out texto);
                AvisarPedido(titulo as string, texto as string);
                return;
            }

            object resultado;
            if ((tipo as string) == "listar")
            {
                resultado = ImpressorasInstaladas();
            }
            else if ((tipo as string) == "imprimir")
            {
                object html, impressora;
                pedido.TryGetValue("html", out html);
                pedido.TryGetValue("deviceName", out impressora);
                resultado = await ImprimirDiretoAsync(html as string ?? "", impressora as string ?? "");
            }
            else return;

            if (navegador == null || navegador.CoreWebView2 == null) return;
            navegador.CoreWebView2.PostWebMessageAsJson(serializador.Serialize(new Dictionary<string, object> { { "canal", "maispedido" }, { "id", id }, { "resultado", resultado } }));
        }

        /// <summary>Impressoras instaladas no Windows, no formato da ponte do app desktop.</summary>
        private static List<Dictionary<string, object>> ImpressorasInstaladas()
        {
            var lista = new List<Dictionary<string, object>>();
            try
            {
                foreach (string nome in System.Drawing.Printing.PrinterSettings.InstalledPrinters)
                    lista.Add(new Dictionary<string, object> { { "name", nome }, { "displayName", nome } });
            }
            catch { }
            return lista;
        }

        /// <summary>
        /// Imprime a comanda sem a janela de impressão: o HTML vai para um WebView2 escondido
        /// (sem scripts) e de lá direto para a impressora escolhida, ou a padrão do Windows.
        /// Uma impressão por vez, na ordem em que chegam.
        /// </summary>
        private async Task<Dictionary<string, object>> ImprimirDiretoAsync(string html, string impressora)
        {
            if (string.IsNullOrEmpty(html) || html.Length > 2000000) return ResultadoImpressao(false, "Pedido de impressão inválido.");
            await filaImpressao.WaitAsync();
            try
            {
                if (navegadorImpressao == null)
                {
                    // Fora da área visível: precisa estar na janela para o WebView2 montar a página.
                    navegadorImpressao = new WebView2 { Size = new Size(480, 900), Location = new Point(-6000, -6000), TabStop = false };
                    Controls.Add(navegadorImpressao);
                    navegadorImpressao.SendToBack();
                    await navegadorImpressao.EnsureCoreWebView2Async(navegador.CoreWebView2.Environment);
                    navegadorImpressao.CoreWebView2.Settings.IsScriptEnabled = false;
                    navegadorImpressao.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                }

                var carregou = new TaskCompletionSource<bool>();
                EventHandler<CoreWebView2NavigationCompletedEventArgs> aoCarregar = (s, e) => carregou.TrySetResult(e.IsSuccess);
                navegadorImpressao.CoreWebView2.NavigationCompleted += aoCarregar;
                try
                {
                    navegadorImpressao.CoreWebView2.NavigateToString(html);
                    var terminou = await Task.WhenAny(carregou.Task, Task.Delay(15000));
                    if (terminou != carregou.Task || !carregou.Task.Result) return ResultadoImpressao(false, "Não foi possível preparar a comanda para impressão.");
                }
                finally
                {
                    navegadorImpressao.CoreWebView2.NavigationCompleted -= aoCarregar;
                }

                var configuracao = navegadorImpressao.CoreWebView2.Environment.CreatePrintSettings();
                if (!string.IsNullOrEmpty(impressora)) configuracao.PrinterName = impressora;
                configuracao.ShouldPrintBackgrounds = true;
                configuracao.ShouldPrintHeaderAndFooter = false;
                configuracao.MarginTop = 0;
                configuracao.MarginBottom = 0;
                configuracao.MarginLeft = 0;
                configuracao.MarginRight = 0;

                var situacao = await navegadorImpressao.CoreWebView2.PrintAsync(configuracao);
                if (situacao == CoreWebView2PrintStatus.Succeeded) return ResultadoImpressao(true, null);
                if (situacao == CoreWebView2PrintStatus.PrinterUnavailable) return ResultadoImpressao(false, "Impressora não encontrada ou desligada. Confira a impressora escolhida na tela Impressora.");
                return ResultadoImpressao(false, "A impressora não imprimiu. Confira se ela está ligada e com papel.");
            }
            catch (Exception erro)
            {
                return ResultadoImpressao(false, "Não foi possível imprimir: " + erro.Message);
            }
            finally
            {
                filaImpressao.Release();
            }
        }

        private static Dictionary<string, object> ResultadoImpressao(bool ok, string mensagem)
        {
            var resultado = new Dictionary<string, object> { { "ok", ok } };
            if (mensagem != null) resultado["message"] = mensagem;
            return resultado;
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
            // Fechar (botão vermelho, Alt+F4, barra de tarefas) com o sistema aberto só esconde a janela:
            // os serviços continuam no ar e os pedidos seguem chegando. Na tela de login, fecha de verdade.
            var peloUsuario = e.CloseReason == CloseReason.UserClosing || (fechouPeloBotao && e.CloseReason == CloseReason.TaskManagerClosing);
            fechouPeloBotao = false;
            if (!saindo && peloUsuario && abas.SelectedTab == paginaSistema)
            {
                e.Cancel = true;
                EsconderNaBandeja();
                return;
            }
            bandeja.Visible = false;
            bandeja.Dispose();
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

            // Uma instância só: abrir o launcher de novo mostra a janela que estava na bandeja.
            bool primeira;
            using (var unica = new System.Threading.Mutex(true, "MaisPedidoAI.Launcher", out primeira))
            {
                if (!primeira)
                {
                    try { System.Threading.EventWaitHandle.OpenExisting("MaisPedidoAI.Mostrar").Set(); } catch { }
                    return;
                }
                using (var sinal = new System.Threading.EventWaitHandle(false, System.Threading.EventResetMode.AutoReset, "MaisPedidoAI.Mostrar"))
                {
                    var janela = new JanelaPrincipal();
                    janela.Shown += async (s, e) => await janela.IniciarAsync();
                    System.Threading.ThreadPool.RegisterWaitForSingleObject(sinal, (estado, expirou) =>
                    {
                        if (janela.IsHandleCreated && !janela.IsDisposed) janela.BeginInvoke((MethodInvoker)janela.MostrarDaBandeja);
                    }, null, -1, false);
                    Application.Run(janela);
                }
            }
        }
    }
}
