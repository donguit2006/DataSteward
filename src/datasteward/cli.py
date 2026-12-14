"""Lệnh `datasteward`: mọi thao tác của pipeline đều chạy được từ đây."""

import typer

app = typer.Typer(no_args_is_help=True, add_completion=False)


@app.callback()
def main() -> None:
    """DataSteward: pipeline, kiểm tra chất lượng và điều tra sự cố."""
