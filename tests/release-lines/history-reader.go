package main

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
)

type line struct {
	ID     string  `json:"id"`
	First  string  `json:"first"`
	Latest *string `json:"latest"`
}

type vector struct {
	Name           string  `json:"name"`
	PURL           string  `json:"purl"`
	AsOf           string  `json:"asOf"`
	VersionCommand *string `json:"versionCommand"`
	Lines          []line  `json:"lines"`
}

func sameValue(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func verify(bin string, expected vector) error {
	output, err := exec.Command("node", bin, "versions", expected.PURL, "--as-of", expected.AsOf, "--json").Output()
	if err != nil {
		return err
	}
	var actual struct {
		VersionCommand *string `json:"versionCommand"`
		History        *struct {
			Lines []line `json:"lines"`
		} `json:"history"`
	}
	if err := json.Unmarshal(output, &actual); err != nil {
		return err
	}
	if !sameValue(actual.VersionCommand, expected.VersionCommand) {
		return fmt.Errorf("unexpected version command")
	}
	if (actual.History != nil) != (expected.Lines != nil) {
		return fmt.Errorf("unexpected history presence")
	}
	if actual.History == nil {
		return nil
	}
	lines := make(map[string]line, len(actual.History.Lines))
	for _, observed := range actual.History.Lines {
		lines[observed.ID] = observed
	}
	for _, want := range expected.Lines {
		got := lines[want.ID]
		if got.First != want.First || !sameValue(got.Latest, want.Latest) {
			return fmt.Errorf("unexpected release bounds for %s", want.ID)
		}
	}
	return nil
}

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: history-reader <vectors.json> <installed ebb bin.js>")
		os.Exit(2)
	}
	data, err := os.ReadFile(os.Args[1])
	if err != nil {
		panic(err)
	}
	var vectors []vector
	if err := json.Unmarshal(data, &vectors); err != nil {
		panic(err)
	}
	for _, expected := range vectors {
		if err := verify(os.Args[2], expected); err != nil {
			fmt.Fprintf(os.Stderr, "%s: %v\n", expected.Name, err)
			os.Exit(1)
		}
	}
	fmt.Printf("Go read %d release history vectors\n", len(vectors))
}
