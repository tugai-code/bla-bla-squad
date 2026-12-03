#[tokio::main]
async fn main() {
    let port = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "45820".into())
        .parse()
        .unwrap();
    let code = std::env::args().nth(2).unwrap_or_else(|| "123456".into());
    let _server = bla_bla_squad_lib::signaling::start(port, code).await.unwrap();
    println!("READY {port}");
    std::future::pending::<()>().await;
}
