defmodule RemoteRetroWeb.RetroChannel.Reply do
  @moduledoc """
  Param parsing and reply shaping for `RemoteRetroWeb.RetroChannel`.

  Errors reply `{:error, %{reason: "..."}}`; changeset failures use reason
  `"invalid"` with the error messages under `errors`.
  """

  def ok(socket, payload), do: {:reply, {:ok, payload}, socket}

  def error(socket, {:error, %Ecto.Changeset{} = changeset}),
    do: {:reply, {:error, %{reason: "invalid", errors: errors(changeset)}}, socket}

  def error(socket, {:error, reason}) when is_atom(reason),
    do: {:reply, {:error, %{reason: Atom.to_string(reason)}}, socket}

  @doc "Reads an integer id from params; unparseable ids can never match a record."
  def id(params, key) do
    case Map.get(params, key) do
      id when is_integer(id) ->
        {:ok, id}

      id when is_binary(id) ->
        case Integer.parse(id) do
          {int, ""} -> {:ok, int}
          _ -> {:error, :not_found}
        end

      _ ->
        {:error, :invalid}
    end
  end

  @doc "Reads a list of `%{\"id\", \"x\", \"y\"}` moves into `[{id, x, y}]`; coordinates must be numbers."
  def moves(moves) when is_list(moves) do
    Enum.reduce_while(moves, {:ok, []}, fn
      %{"x" => x, "y" => y} = move, {:ok, acc} when is_number(x) and is_number(y) ->
        case id(move, "id") do
          {:ok, id} -> {:cont, {:ok, [{id, x, y} | acc]}}
          error -> {:halt, error}
        end

      _, _ ->
        {:halt, {:error, :invalid}}
    end)
    |> case do
      {:ok, parsed} -> {:ok, Enum.reverse(parsed)}
      error -> error
    end
  end

  def moves(_), do: {:error, :invalid}

  defp errors(changeset) do
    Ecto.Changeset.traverse_errors(changeset, fn {message, opts} ->
      Regex.replace(~r"%{(\w+)}", message, fn _, key ->
        opts |> Keyword.get(String.to_existing_atom(key), key) |> to_string()
      end)
    end)
  end
end
